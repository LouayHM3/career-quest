import 'dotenv/config';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import express from 'express';
import helmet from 'helmet';
import { Server } from 'socket.io';
import { db, missionDurations } from './db.js';
import { defaultOffer, focusPenalty, keywordsForOffer, scoreCorrections, scoreKeywords, scoreSummary } from './scoring.js';
import { atsQuestions, cvErrorsForOffer, offerCv, publicCv, skillsFromDescription, standBrand, submittedCv } from './offerKits.js';
import { avatarWithDefaults, validAvatar } from '../avatar.js';
import { letterMaxScore, letterRubric } from '../letterRubric.js';
import { runwayDuration } from '../runway.js';

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true } });
const PORT = Number(process.env.PORT || 3000);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'career2026';
const publicHosting = process.env.NODE_ENV === 'production';
if (publicHosting && (ADMIN_PASSWORD.trim().length < 12 || ADMIN_PASSWORD === 'career2026')) {
  throw new Error('Définissez un mot de passe animateur dédié d’au moins 12 caractères dans ADMIN_PASSWORD.');
}
if (process.env.RENDER === 'true') app.set('trust proxy', 1);
const loginAttempts = new Map();
const loginWindow = 10 * 60 * 1000;
const adminTokens = new Set();
const focusStarts = new Map();
const groupSockets = new Map();
const reopened = new Set();
const uploadDir = path.resolve(process.env.UPLOAD_PATH || 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '100kb' }));
app.use('/uploads', express.static(uploadDir));
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
app.get('/healthz', (_req, res) => {
  db.prepare('SELECT 1').get();
  res.json({ ok: true });
});

function fail(res, status, message) { return res.status(status).json({ error: message }); }
function parseJson(value, fallback = {}) { try { return JSON.parse(value); } catch { return fallback; } }
function publicGroup(row) {
  return { id: row.id, name: row.name, logo_path: row.logo_path, members: parseJson(row.members_json, []), avatar: parseJson(row.avatar_json, null), total_score: row.total_score, penalty_total: row.penalty_total };
}
function currentLevel() { return db.prepare('SELECT * FROM levels WHERE status IN (?,?) ORDER BY "order" LIMIT 1').get('running', 'paused') || null; }
function getRemaining(level) {
  if (!level) return 0;
  const start = level.started_at || Date.now();
  const elapsed = level.status === 'paused' ? 0 : Math.floor((Date.now() - start) / 1000);
  return Math.max(0, level.duration_sec - elapsed);
}
function emitState() {
  const state = { ...snapshot(), serverTime: Date.now() };
  io.except('admins').emit('state', state);
  io.to('admins').emit('state', { ...state, groups: adminGroups() });
}
function adminGroups() {
  return db.prepare('SELECT id,code,name,logo_path,total_score,penalty_total FROM groups ORDER BY id')
    .all().map((group) => ({ ...group, online: Boolean(groupSockets.get(group.id)?.size) }));
}
function snapshot() {
  const level = currentLevel();
  const globalPaused = Boolean(level && level.status === 'paused');
  return {
    currentLevel: level ? { id: level.id, order: level.order, type: level.type, title: level.title, status: level.status, remaining: getRemaining(level), duration_sec: level.duration_sec, config_json: level.config_json } : null,
    globalPaused,
    runway: getRunway(),
    levels: db.prepare('SELECT id,"order",type,title,status,duration_sec,config_json FROM levels ORDER BY "order"').all(),
    topics: db.prepare(`SELECT t.id,t.company,t.pfe_subject,t.description,taken_by_group_id,g.name AS taken_by FROM topics t LEFT JOIN groups g ON g.id=t.taken_by_group_id ORDER BY t.id`).all().map(standBrand),
    defaultOffer,
    podium: parseJson(db.prepare('SELECT podium_json FROM finale WHERE id=1').get()?.podium_json, null),
    groups: [],
    settings: { focusGrace: Number(process.env.FOCUS_GRACE_SEC || 5), firstFree: process.env.FOCUS_FIRST_FREE !== 'false' }
  };
}
function getRunway() {
  const show = db.prepare('SELECT * FROM runway_show WHERE id=1').get();
  if (!show) return null;
  const lineup = parseJson(show.lineup_json, []);
  const now = Date.now();
  const endsAt = show.started_at + runwayDuration(lineup.length);
  return { lineup, startedAt: show.started_at, endsAt, serverTime: now, active: !show.stopped_at && now < endsAt };
}

function endRunway() {
  const show = db.prepare('SELECT resume_level_id FROM runway_show WHERE id=1 AND stopped_at IS NULL').get();
  if (!show) return false;
  const now = Date.now();
  db.transaction(() => {
    db.prepare('UPDATE runway_show SET stopped_at=? WHERE id=1').run(now);
    if (show.resume_level_id) {
      db.prepare("UPDATE levels SET status='running', started_at=?, paused_at=NULL WHERE id=? AND status='paused'").run(now, show.resume_level_id);
    }
  })();
  return true;
}

function runwayCandidates() {
  return db.prepare('SELECT id,name,avatar_json FROM groups WHERE json_array_length(members_json)>0 ORDER BY id').all()
    .flatMap(({ id, name, avatar_json }) => {
      const avatar = parseJson(avatar_json, null);
      return validAvatar(avatar) ? [{ id, name, avatar: avatarWithDefaults(avatar) }] : [];
    });
}
function requireGroup(req, res, next) {
  const token = req.get('x-group-session');
  if (!token) return fail(res, 401, 'Session de groupe manquante.');
  const group = db.prepare('SELECT * FROM groups WHERE session_id=?').get(token);
  if (!group) return fail(res, 401, 'Session expirée. Reconnectez-vous avec votre code.');
  req.group = group;
  next();
}
function requireAdmin(req, res, next) {
  if (!adminTokens.has(req.get('x-admin-token'))) return fail(res, 401, 'Accès administrateur requis.');
  next();
}
function updateGroupTotals(groupId) {
  const submissionScore = db.prepare('SELECT COALESCE(SUM(score),0) AS score FROM submissions WHERE group_id=?').get(groupId).score;
  const bonusPoints = db.prepare('SELECT COALESCE(SUM(points),0) AS score FROM bonus_events WHERE group_id=?').get(groupId).score;
  const penalties = db.prepare('SELECT COALESCE(SUM(penalty),0) AS score FROM focus_events WHERE group_id=?').get(groupId).score;
  const totals = scoreSummary(submissionScore, bonusPoints, penalties);
  db.prepare('UPDATE groups SET total_score=?,penalty_total=? WHERE id=?').run(totals.total_score, totals.penalty_total, groupId);
}
function upsertSubmission(groupId, levelId, payload, score) {
  db.prepare(`INSERT INTO submissions(group_id,level_id,payload_json,score) VALUES (?,?,?,?)
    ON CONFLICT(group_id,level_id) DO UPDATE SET payload_json=excluded.payload_json,score=excluded.score,created_at=CURRENT_TIMESTAMP`)
    .run(groupId, levelId, JSON.stringify(payload), score);
  updateGroupTotals(groupId);
}
function markHandedIn(groupId, levelId) {
  db.prepare(`INSERT INTO mission_handins(group_id,level_id) VALUES (?,?)
    ON CONFLICT(group_id,level_id) DO UPDATE SET submitted_at=CURRENT_TIMESTAMP`).run(groupId, levelId);
}
function handInFor(groupId, levelId) {
  return db.prepare('SELECT submitted_at FROM mission_handins WHERE group_id=? AND level_id=?').get(groupId, levelId);
}
function reservedOffer(groupId) {
  return db.prepare('SELECT * FROM topics WHERE taken_by_group_id=?').get(groupId);
}
function keywordDeck(groupId, levelId) {
  const topic = reservedOffer(groupId);
  const description = topic?.description || defaultOffer;
  const configured = skillsFromDescription(description);
  if (configured.length) return configured.map((keyword) => ({ keyword, points: 2 }));
  const bank = db.prepare('SELECT * FROM keyword_bank WHERE level_id=?').all(levelId)
    .filter((row) => !row.is_decoy).map(({ keyword, points }) => ({ keyword, points }));
  return keywordsForOffer(bank, description).slice(0, 10);
}
function correctionErrors(level, groupId) {
  const cv = level.type === 'cv' ? offerCv(reservedOffer(groupId)) : null;
  return cv ? cvErrorsForOffer(cv) : db.prepare('SELECT * FROM cv_errors WHERE level_id=?').all(level.id);
}

function applicationDocuments(groupId) {
  const sources = db.prepare(`SELECT l.type,l.config_json,s.payload_json FROM mission_handins h
    JOIN levels l ON l.id=h.level_id
    JOIN submissions s ON s.level_id=h.level_id AND s.group_id=h.group_id
    WHERE h.group_id=? AND l.type IN ('cv','letter')`).all(groupId);
  const cv = sources.find(({ type }) => type === 'cv');
  const letter = parseJson(sources.find(({ type }) => type === 'letter')?.payload_json);
  return {
    cv: cv ? submittedCv(offerCv(reservedOffer(groupId)), (parseJson(cv.config_json).lines || []).map((text, index) => ({ id: String(index + 1), text })), parseJson(cv.payload_json)) : null,
    letter: letter.status === 'submitted' && typeof letter.text === 'string' && letter.text.trim() ? letter.text : null
  };
}
function closeLevel(level) {
  if (!level) return;
  for (const key of focusStarts.keys()) if (key.endsWith(`:${level.id}`)) focusStarts.delete(key);
  for (const key of reopened) if (key.startsWith(`${level.id}:`)) reopened.delete(key);
  if (level.type === 'keywords') {
    for (const sub of db.prepare('SELECT * FROM submissions WHERE level_id=?').all(level.id)) {
      const payload = parseJson(sub.payload_json, {});
      const deck = keywordDeck(sub.group_id, level.id);
      const result = scoreKeywords(payload.text || '', deck, deck.length);
      upsertSubmission(sub.group_id, level.id, { ...payload, result }, result.score);
    }
  }
  if (level.type === 'cv') {
    for (const sub of db.prepare('SELECT * FROM submissions WHERE level_id=?').all(level.id)) {
      const payload = parseJson(sub.payload_json, {});
      const result = scoreCorrections(payload.answers || [], correctionErrors(level, sub.group_id));
      upsertSubmission(sub.group_id, level.id, { ...payload, result }, result.score);
    }
  }
  db.prepare('UPDATE levels SET status=?,started_at=NULL,paused_at=NULL WHERE id=?').run('closed', level.id);
  emitState();
}
function levelIsOpenForGroup(level, groupId) {
  if (level?.status === 'running' && getRemaining(level) <= 0) {
    closeLevel(level);
    return false;
  }
  return level?.status === 'running' || reopened.has(`${level?.id}:${groupId}`);
}

app.get('/api/state', (req, res) => {
  if (!req.get('x-group-session')) {
    const data = snapshot();
    delete data.runway;
    delete data.podium;
    data.topics = data.topics.map(({ taken_by, taken_by_group_id, ...topic }) => topic);
    return res.json(data);
  }
  return requireGroup(req, res, () => {
    const data = snapshot();
    const { group } = req;
    const submissions = db.prepare('SELECT * FROM submissions WHERE group_id=?').all(group.id);
    const badges = db.prepare('SELECT badge_key FROM badges WHERE group_id=?').all(group.id).map((badge) => badge.badge_key);
    data.me = { ...publicGroup(group), submissions: Object.fromEntries(submissions.map((s) => [s.level_id, { ...s, payload: parseJson(s.payload_json) }])), badges };
    data.me.focused = focusStarts.has(`${group.id}:${data.currentLevel?.id}`);
    data.me.handIns = Object.fromEntries(db.prepare('SELECT level_id,submitted_at FROM mission_handins WHERE group_id=?').all(group.id).map(({ level_id, submitted_at }) => [level_id, submitted_at]));
    data.me.runwayScore = db.prepare("SELECT points FROM bonus_events WHERE group_id=? AND type='runway'").get(group.id)?.points ?? null;
    data.me.cv = publicCv(offerCv(reservedOffer(group.id)));
    if (data.currentLevel?.type === 'email') data.me.applicationDocuments = applicationDocuments(group.id);
    if (data.currentLevel?.type === 'keywords') {
      const count = keywordDeck(group.id, data.currentLevel.id).length;
      data.me.keywordChallenge = { count, questions: atsQuestions.slice(0, count).map(([statement]) => statement) };
    }
    res.json(data);
  });
});

app.post('/api/admin/login', (req, res) => {
  const now = Date.now();
  for (const [address, attempt] of loginAttempts) if (attempt.expiresAt <= now) loginAttempts.delete(address);
  const attempt = loginAttempts.get(req.ip) || { count: 0, expiresAt: now + loginWindow };
  if (publicHosting && attempt.count >= 12) {
    res.set('Retry-After', String(Math.ceil((attempt.expiresAt - now) / 1000)));
    return fail(res, 429, 'Trop de tentatives. Réessayez dans quelques minutes.');
  }
  if (typeof req.body?.password !== 'string' || req.body.password !== ADMIN_PASSWORD) {
    if (publicHosting) loginAttempts.set(req.ip, { ...attempt, count: attempt.count + 1 });
    return fail(res, 401, 'Mot de passe incorrect.');
  }
  loginAttempts.delete(req.ip);
  const token = crypto.randomBytes(32).toString('hex');
  adminTokens.add(token);
  res.json({ token });
});
app.post('/api/admin/logout', requireAdmin, (req, res) => {
  const token = req.get('x-admin-token');
  adminTokens.delete(token);
  for (const socket of io.sockets.sockets.values()) if (socket.data.adminToken === token) socket.disconnect(true);
  res.json({ ok: true });
});
app.get('/api/admin/dashboard', requireAdmin, (req, res) => {
  const data = snapshot();
  data.groups = adminGroups();
  data.reopened = [...reopened];
  data.handIns = db.prepare('SELECT group_id,level_id,submitted_at FROM mission_handins').all();
  data.runwayCandidates = runwayCandidates();
  data.runwayMarks = Object.fromEntries(db.prepare("SELECT group_id,points FROM bonus_events WHERE type='runway'").all().map(({ group_id, points }) => [group_id, points]));
  data.submissions = db.prepare(`SELECT s.*,g.name AS group_name,l.title AS level_title,l.type FROM submissions s JOIN groups g ON g.id=s.group_id JOIN levels l ON l.id=s.level_id ORDER BY s.created_at DESC`).all().map((s) => ({ ...s, payload: parseJson(s.payload_json) }));
  data.inbox = db.prepare('SELECT i.*,g.name AS group_name FROM inbox i JOIN groups g ON g.id=i.group_id ORDER BY received_at DESC').all()
    .map(({ cv_document_json, ...entry }) => ({ ...entry, cv_document: parseJson(cv_document_json, null) }));
  data.focusEvents = db.prepare('SELECT f.*,g.name AS group_name,l.title AS level_title FROM focus_events f JOIN groups g ON g.id=f.group_id JOIN levels l ON l.id=f.level_id ORDER BY f.id DESC LIMIT 200').all();
  data.keywordBank = db.prepare('SELECT * FROM keyword_bank ORDER BY level_id,id').all();
  data.cvErrors = db.prepare('SELECT * FROM cv_errors ORDER BY level_id,id').all();
  res.json(data);
});
app.post('/api/admin/groups', requireAdmin, (req, res) => {
  const { count = 1, names = [] } = req.body || {};
  if (!Number.isInteger(count) || count < 1 || count > 30 || !Array.isArray(names)) return fail(res, 400, 'Nombre de groupes invalide (1 à 30).');
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const create = db.prepare('INSERT INTO groups(code,name) VALUES (?,?)');
  const created = [];
  for (let i = 0; i < count; i++) {
    let code;
    do { code = Array.from({ length: 6 }, () => alphabet[crypto.randomInt(alphabet.length)]).join(''); } while (db.prepare('SELECT id FROM groups WHERE code=?').get(code));
    const name = typeof names[i] === 'string' && names[i].trim() ? names[i].trim().slice(0, 40) : `Équipe ${db.prepare('SELECT COUNT(*) AS n FROM groups').get().n + 1}`;
    if (db.prepare('SELECT id FROM groups WHERE lower(name)=lower(?)').get(name)) return fail(res, 409, `Le nom « ${name} » existe déjà.`);
    const result = create.run(code, name);
    created.push({ id: Number(result.lastInsertRowid), code, name });
  }
  emitState();
  res.status(201).json({ groups: created });
});
app.post('/api/groups/join', (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) return fail(res, 400, 'Le code doit contenir 6 caractères.');
  const group = db.prepare('SELECT * FROM groups WHERE code=?').get(code);
  if (!group) return fail(res, 404, 'Code inconnu. Demandez un code à l’animateur.');
  const existing = req.body?.session;
  if (group.session_id && group.session_id !== existing) return fail(res, 409, 'Ce code est déjà utilisé sur un autre appareil. Demandez de l’aide à l’animateur.');
  const token = group.session_id || crypto.randomBytes(32).toString('hex');
  db.prepare('UPDATE groups SET session_id=? WHERE id=?').run(token, group.id);
  res.json({ token, group: publicGroup(db.prepare('SELECT * FROM groups WHERE id=?').get(group.id)) });
});
app.post('/api/group/logout', requireGroup, (req, res) => {
  db.prepare('UPDATE groups SET session_id=NULL WHERE id=?').run(req.group.id);
  for (const key of focusStarts.keys()) if (key.startsWith(`${req.group.id}:`)) focusStarts.delete(key);
  for (const socketId of groupSockets.get(req.group.id) || []) io.sockets.sockets.get(socketId)?.disconnect(true);
  emitState();
  res.json({ ok: true });
});
app.post('/api/group/profile', requireGroup, (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 40);
  const members = req.body?.members;
  const avatar = req.body?.avatar;
  if (avatar !== undefined && !validAvatar(avatar)) return fail(res, 400, 'Personnalisation de l’avatar invalide.');
  if (name.length < 2 || !Array.isArray(members) || members.length > 10 || members.some((m) => typeof m !== 'string' || m.length > 60)) return fail(res, 400, 'Nom (2 à 40 caractères) et liste des membres requis.');
  const conflict = db.prepare('SELECT id FROM groups WHERE lower(name)=lower(?) AND id<>?').get(name, req.group.id);
  if (conflict) return fail(res, 409, 'Ce nom d’équipe est déjà pris.');
  const avatarJson = avatar === undefined ? req.group.avatar_json : JSON.stringify(avatarWithDefaults(avatar));
  const cleanMembers = members.map((member) => member.trim()).filter(Boolean);
  const submit = req.body?.submit === true;
  const level = db.prepare("SELECT id FROM levels WHERE type='profile'").get();
  if (submit && (!cleanMembers.length || !avatar || !level)) return fail(res, 400, 'Ajoutez les membres et choisissez votre avatar avant de remettre le profil.');
  db.transaction(() => {
    db.prepare('UPDATE groups SET name=?,members_json=?,avatar_json=? WHERE id=?').run(name, JSON.stringify(cleanMembers), avatarJson, req.group.id);
    if (submit) markHandedIn(req.group.id, level.id);
  })();
  emitState();
  res.json({ ok: true });
});
app.post('/api/group/topics/:id', requireGroup, (req, res) => {
  const level = db.prepare('SELECT * FROM levels WHERE type=?').get('topics');
  if (!levelIsOpenForGroup(level, req.group.id)) return fail(res, 409, 'Le choix de sujet est fermé.');
  try {
    const taken = db.transaction(() => {
      const result = db.prepare('UPDATE topics SET taken_by_group_id=? WHERE id=? AND taken_by_group_id IS NULL').run(req.group.id, Number(req.params.id));
      if (!result.changes) throw new Error('Sujet déjà choisi ou indisponible.');
      const topic = db.prepare('SELECT * FROM topics WHERE id=?').get(Number(req.params.id));
      upsertSubmission(req.group.id, level.id, { topic_id: topic.id }, 0);
      markHandedIn(req.group.id, level.id);
      return topic;
    })();
    emitState();
    return res.json({ topic: taken });
  } catch (error) { return fail(res, 409, error.message); }
});
app.put('/api/group/submissions/:type', requireGroup, (req, res) => {
  const type = String(req.params.type);
  const level = db.prepare('SELECT * FROM levels WHERE type=?').get(type);
  if (!level || !levelIsOpenForGroup(level, req.group.id)) return fail(res, 409, 'Ce niveau est fermé.');
  const payload = req.body;
  const submit = payload?.submit === true;
  if (['keywords', 'cv'].includes(type) && handInFor(req.group.id, level.id)) return fail(res, 409, 'Votre travail a déjà été remis pour cette mission.');
  let score = 0;
  if (type === 'profile') return fail(res, 400, 'Utilisez le formulaire de profil.');
  if (type === 'keywords') {
    if (typeof payload?.text !== 'string' || payload.text.length > 12000) return fail(res, 400, 'Le texte doit contenir au maximum 12 000 caractères.');
    const words = payload.text.split(/\r?\n/).map((word) => word.trim()).filter(Boolean);
    if (submit && !words.length) return fail(res, 400, 'Ajoutez au moins une expression avant de remettre votre travail.');
    const deck = keywordDeck(req.group.id, level.id);
    const previous = db.prepare('SELECT payload_json FROM submissions WHERE group_id=? AND level_id=?').get(req.group.id, level.id);
    const previousPayload = parseJson(previous?.payload_json, {});
    const limit = Math.max(deck.length, (previousPayload.text || '').split(/\r?\n/).filter((word) => word.trim()).length);
    if (words.length > limit) return fail(res, 400, `Limite de ${deck.length} mots-clés pour cette offre.`);
    const result = scoreKeywords(payload.text, deck, deck.length);
    db.transaction(() => {
      upsertSubmission(req.group.id, level.id, { text: payload.text, quiz: previousPayload.quiz, ...(level.status === 'closed' ? { result } : {}) }, result.score);
      if (submit) markHandedIn(req.group.id, level.id);
    })();
    emitState();
    return res.json({ saved: true, score: result.score });
  } else if (type === 'letter') {
    if (typeof payload?.text !== 'string' || !['draft', 'submitted'].includes(payload.status)) return fail(res, 400, 'Lettre invalide.');
    const text = payload.text.trim();
    if (!text || text.length > 6000) return fail(res, 400, 'Rédigez une lettre de 1 à 6 000 caractères.');
    const previous = db.prepare('SELECT payload_json FROM submissions WHERE group_id=? AND level_id=?').get(req.group.id, level.id);
    const saved = parseJson(previous?.payload_json);
    if (saved.rating) return fail(res, 409, 'Votre lettre a déjà été notée.');
    if (saved.status === 'submitted' && payload.status === 'draft') return fail(res, 409, 'Renvoyez la lettre pour remplacer votre version remise.');
    db.transaction(() => {
      upsertSubmission(req.group.id, level.id, { text, status: payload.status, revision: crypto.randomUUID() }, 0);
      if (payload.status === 'submitted') markHandedIn(req.group.id, level.id);
    })();
    emitState();
    return res.json({ saved: true, status: payload.status });
  } else if (type === 'cv') {
    if (!Array.isArray(payload?.answers) || payload.answers.length > 30) return fail(res, 400, 'Réponses invalides.');
    const errors = correctionErrors(level, req.group.id);
    const answers = [...new Map(payload.answers.map((answer) => {
      const clean = { block_ref: String(answer?.block_ref || '').slice(0, 10), correction: String(answer?.correction || '').slice(0, 500), issue: String(answer?.issue || '').slice(0, 50) };
      return [clean.block_ref, clean];
    })).values()];
    const result = scoreCorrections(answers, errors);
    if (submit && !answers.some(({ block_ref, correction }) => correction.trim() && errors.some((entry) => entry.block_ref === block_ref))) {
      return fail(res, 400, 'Ajoutez au moins une proposition de correction avant de remettre votre travail.');
    }
    score = result.score;
    db.transaction(() => {
      upsertSubmission(req.group.id, level.id, { answers, result }, score);
      if (submit) markHandedIn(req.group.id, level.id);
    })();
    emitState();
    return res.json({ saved: true, score, result });
  } else return fail(res, 400, 'Type de niveau invalide.');
});
app.post('/api/group/ats-quiz', requireGroup, (req, res) => {
  const level = db.prepare("SELECT * FROM levels WHERE type='keywords'").get();
  if (!levelIsOpenForGroup(level, req.group.id)) return fail(res, 409, 'Le vrai/faux ATS est fermé.');
  if (handInFor(req.group.id, level.id)) return fail(res, 409, 'Votre travail a déjà été remis.');
  const { index, answer } = req.body || {};
  const deck = keywordDeck(req.group.id, level.id);
  if (!Number.isInteger(index) || index < 0 || index >= deck.length || typeof answer !== 'boolean') return fail(res, 400, 'Réponse invalide.');
  const previous = db.prepare('SELECT payload_json,score FROM submissions WHERE group_id=? AND level_id=?').get(req.group.id, level.id);
  const payload = parseJson(previous?.payload_json, { text: '' });
  const quiz = payload.quiz || {};
  if (Object.hasOwn(quiz, index)) return res.json(quiz[index]);
  const usedHints = new Set(Object.values(quiz).map((item) => item.hint));
  for (const keyword of scoreKeywords(payload.text || '', deck, deck.length).found) usedHints.add(keyword);
  const available = deck.filter(({ keyword }) => !usedHints.has(keyword));
  const correct = answer === atsQuestions[index][1];
  const hint = correct && available.length ? available[crypto.randomInt(available.length)].keyword : null;
  const outcome = { correct, hint };
  upsertSubmission(req.group.id, level.id, { ...payload, quiz: { ...quiz, [index]: outcome } }, previous?.score || 0);
  emitState();
  res.json(outcome);
});
app.post('/api/group/joker', requireGroup, (req, res) => {
  const level = currentLevel();
  if (level?.type !== 'cv') return fail(res, 409, 'Le joker est disponible pendant la correction du CV.');
  if (handInFor(req.group.id, level.id)) return fail(res, 409, 'Votre CV a déjà été remis.');
  const used = db.prepare('SELECT COUNT(*) AS n FROM bonus_events WHERE group_id=? AND level_id=? AND type=?').get(req.group.id, level.id, 'joker').n;
  if (used >= 2) return fail(res, 409, 'Deux jokers maximum par niveau.');
  const errors = correctionErrors(level, req.group.id);
  const sub = db.prepare('SELECT * FROM submissions WHERE group_id=? AND level_id=?').get(req.group.id, level.id);
  const fixed = new Set((sub ? parseJson(sub.payload_json, {}).result?.correct : []) || []);
  const target = errors.find((item) => !fixed.has(item.block_ref));
  if (!target) return fail(res, 409, 'Aucune nouvelle zone à révéler.');
  db.prepare('INSERT INTO bonus_events(group_id,level_id,type,points) VALUES (?,?,?,?)').run(req.group.id, level.id, 'joker', -2);
  updateGroupTotals(req.group.id);
  emitState();
  res.json({ block_ref: target.block_ref, label: target.label, penalty: 2 });
});
app.post('/api/group/mail', requireGroup, (req, res) => {
  const level = db.prepare("SELECT * FROM levels WHERE type='email'").get();
  if (!levelIsOpenForGroup(level, req.group.id)) return fail(res, 409, 'L’envoi est fermé.');
  if (!req.is('application/json')) return fail(res, 415, 'Envoyez le message depuis le guichet de candidature.');
  const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
  const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
  if (!subject || !body || subject.length > 150 || body.length > 6000) {
    return fail(res, 400, 'Objet requis (150 caractères max.) et message requis (6 000 caractères max.).');
  }
  const groupId = req.group.id;
  const { cv, letter } = applicationDocuments(groupId);
  if (!cv || !letter) return fail(res, 409, 'Le CV corrigé et la lettre de motivation doivent avoir été remis avant l’envoi.');
  const cvJson = JSON.stringify(cv);
  const id = db.transaction(() => {
    const previous = db.prepare('SELECT * FROM inbox WHERE group_id=?').get(groupId);
    if (previous && previous.subject === subject && previous.body === body && previous.cv_document_json === cvJson && previous.letter_text === letter) {
      return previous.id;
    }
    let id = previous?.id;
    if (previous) {
      db.prepare(`UPDATE inbox SET subject=?,body=?,cv_document_json=?,letter_text=?,
        received_at=CURRENT_TIMESTAMP,admin_rating_json='{}' WHERE id=?`).run(subject, body, cvJson, letter, id);
    } else {
      id = db.prepare('INSERT INTO inbox(group_id,subject,body,cv_document_json,letter_text) VALUES (?,?,?,?,?)')
        .run(groupId, subject, body, cvJson, letter).lastInsertRowid;
    }
    db.prepare("DELETE FROM bonus_events WHERE group_id=? AND type='recruiter'").run(groupId);
    upsertSubmission(groupId, level.id, { subject, body }, 0);
    markHandedIn(groupId, level.id);
    return id;
  }).immediate();
  emitState();
  res.status(201).json({ id });
});
app.post('/api/group/focus', requireGroup, (req, res) => {
  const type = String(req.body?.type);
  const level = currentLevel();
  if (!['blur', 'hidden', 'fullscreen_exit'].includes(type)) return fail(res, 400, 'Événement de focus inconnu.');
  if (!level || level.status !== 'running') return res.json({ ignored: true });
  const key = `${req.group.id}:${level.id}`;
  if (type === 'blur' || type === 'hidden' || type === 'fullscreen_exit') {
    if (!focusStarts.has(key)) focusStarts.set(key, { time: Date.now(), level_id: level.id, type });
    return res.json({ tracked: true });
  }
  res.json({ ok: true });
});
app.post('/api/group/focus/return', requireGroup, (req, res) => {
  const level = currentLevel();
  if (!level) return res.json({ penalty: 0 });
  const key = `${req.group.id}:${level.id}`;
  const start = focusStarts.get(key);
  if (!start) return res.json({ penalty: 0 });
  focusStarts.delete(key);
  const durationSec = Math.floor((Date.now() - start.time) / 1000);
  const exitIndex = db.prepare('SELECT COUNT(*) AS n FROM focus_events WHERE group_id=? AND level_id=?').get(req.group.id, level.id).n + 1;
  const alreadyPenalized = db.prepare('SELECT COALESCE(SUM(penalty),0) AS n FROM focus_events WHERE group_id=? AND level_id=?').get(req.group.id, level.id).n;
  const penalty = focusPenalty({ durationSec, graceSec: Number(process.env.FOCUS_GRACE_SEC || 5), firstFree: process.env.FOCUS_FIRST_FREE !== 'false', exitIndex, exitPenalty: Number(process.env.FOCUS_EXIT_PENALTY || 2), perTenSecPenalty: Number(process.env.FOCUS_PER_10_SEC_PENALTY || 1), cap: Math.max(0, Number(process.env.FOCUS_LEVEL_CAP || 10) - alreadyPenalized), paused: level.status !== 'running' });
  db.prepare('INSERT INTO focus_events(group_id,level_id,type,duration_sec,penalty) VALUES (?,?,?,?,?)').run(req.group.id, level.id, start.type, durationSec, penalty);
  updateGroupTotals(req.group.id);
  emitState();
  res.json({ penalty, durationSec });
});
app.post('/api/admin/levels/:id/action', requireAdmin, (req, res) => {
  const level = db.prepare('SELECT * FROM levels WHERE id=?').get(Number(req.params.id));
  if (!level) return fail(res, 404, 'Niveau introuvable.');
  const action = String(req.body?.action || '');
  const now = Date.now();
  if (action === 'start') {
    const active = currentLevel();
    if (level.status === 'closed' || (active && active.id !== level.id)) return fail(res, 409, 'Terminez la mission en cours avant d’en démarrer une autre.');
    db.prepare('UPDATE levels SET status=?,started_at=?,paused_at=NULL WHERE id=?').run('running', now - Math.max(0, level.duration_sec - getRemaining(level)) * 1000, level.id);
  } else if (action === 'pause') {
    if (level.status !== 'running') return fail(res, 409, 'Ce niveau n’est pas en cours.');
    const remaining = getRemaining(level);
    db.prepare('UPDATE levels SET status=?,duration_sec=?,started_at=NULL,paused_at=? WHERE id=?').run('paused', remaining, now, level.id);
    focusStarts.clear();
  } else if (action === 'stop') {
    if (!['running', 'paused'].includes(level.status)) return fail(res, 409, 'La mission n’est pas en cours.');
    closeLevel(level);
  }
  else if (action === 'next') {
    if (currentLevel()?.id !== level.id) return fail(res, 409, 'La mission active a changé.');
    closeLevel(level);
    const next = db.prepare('SELECT * FROM levels WHERE "order">? ORDER BY "order" LIMIT 1').get(level.order);
    if (next && next.status === 'locked') db.prepare('UPDATE levels SET status=?,started_at=? WHERE id=?').run('running', now, next.id);
  } else if (action === 'add-minute' || action === 'add-five') {
    db.prepare('UPDATE levels SET duration_sec=duration_sec+? WHERE id=?').run(action === 'add-minute' ? 60 : 300, level.id);
  } else return fail(res, 400, 'Action inconnue.');
  emitState();
  res.json({ ok: true, state: snapshot() });
});
app.post('/api/admin/reopen', requireAdmin, (req, res) => {
  const levelId = Number(req.body?.levelId), groupId = Number(req.body?.groupId);
  if (!db.prepare('SELECT id FROM levels WHERE id=?').get(levelId) || !db.prepare('SELECT id FROM groups WHERE id=?').get(groupId)) return fail(res, 404, 'Groupe ou niveau introuvable.');
  const key = `${levelId}:${groupId}`;
  if (req.body?.open === false) reopened.delete(key);
  else reopened.add(key);
  emitState();
  res.json({ ok: true });
});
app.post('/api/admin/score', requireAdmin, (req, res) => {
  const groupId = Number(req.body?.groupId), points = Number(req.body?.points);
  if (!Number.isInteger(groupId) || !db.prepare('SELECT id FROM groups WHERE id=?').get(groupId) || !Number.isInteger(points) || Math.abs(points) > 100) return fail(res, 400, 'Groupe ou ajustement invalide (-100 à 100).');
  db.prepare('INSERT INTO bonus_events(group_id,level_id,type,points) VALUES (?,?,?,?)').run(groupId, currentLevel()?.id || null, 'manual', points);
  updateGroupTotals(groupId); emitState(); res.json({ ok: true });
});
app.post('/api/admin/topics', requireAdmin, (req, res) => {
  const company = String(req.body?.company || '').trim().slice(0, 100);
  const pfeSubject = String(req.body?.pfe_subject || '').trim().slice(0, 200);
  const description = String(req.body?.description || '').trim();
  if (!company || !pfeSubject || !description || description.length > 3000) return fail(res, 400, 'Entreprise, sujet et description de 3 000 caractères maximum requis.');
  const result = db.prepare('INSERT INTO topics(company,pfe_subject,description) VALUES (?,?,?)').run(company, pfeSubject, description);
  emitState(); res.status(201).json({ id: Number(result.lastInsertRowid) });
});
app.put('/api/admin/topics/:id/description', requireAdmin, (req, res) => {
  const description = String(req.body?.description || '').trim();
  if (!description || description.length > 3000) return fail(res, 400, 'Saisissez une description de 1 à 3 000 caractères.');
  const result = db.prepare('UPDATE topics SET description=? WHERE id=?').run(description, Number(req.params.id));
  if (!result.changes) return fail(res, 404, 'Sujet introuvable.');
  emitState(); res.json({ ok: true });
});
app.delete('/api/admin/topics/:id', requireAdmin, (req, res) => {
  const result = db.prepare('DELETE FROM topics WHERE id=? AND taken_by_group_id IS NULL').run(Number(req.params.id));
  if (!result.changes) return fail(res, 409, 'Sujet introuvable ou déjà choisi.');
  emitState(); res.json({ ok: true });
});
app.post('/api/admin/keywords', requireAdmin, (req, res) => {
  const levelId = Number(req.body?.levelId), keyword = String(req.body?.keyword || '').trim().slice(0, 100);
  const points = Number(req.body?.points), aliases = req.body?.aliases || [];
  if (!db.prepare('SELECT id FROM levels WHERE id=? AND type=?').get(levelId, 'keywords') || !keyword || !Number.isInteger(points) || points < 1 || points > 20 || !Array.isArray(aliases) || aliases.length > 10 || aliases.some((item) => typeof item !== 'string' || item.length > 100)) return fail(res, 400, 'Mot-clé invalide.');
  const result = db.prepare('INSERT INTO keyword_bank(level_id,keyword,aliases_json,points,is_decoy) VALUES (?,?,?,?,?)').run(levelId, keyword, JSON.stringify(aliases), points, req.body?.is_decoy ? 1 : 0);
  emitState(); res.status(201).json({ id: Number(result.lastInsertRowid) });
});
app.delete('/api/admin/keywords/:id', requireAdmin, (req, res) => {
  const result = db.prepare('DELETE FROM keyword_bank WHERE id=?').run(Number(req.params.id));
  if (!result.changes) return fail(res, 404, 'Mot-clé introuvable.');
  emitState(); res.json({ ok: true });
});
app.post('/api/admin/errors', requireAdmin, (req, res) => {
  const levelId = Number(req.body?.levelId), blockRef = String(req.body?.block_ref || '').trim().slice(0, 10);
  const label = String(req.body?.label || '').trim().slice(0, 200);
  const corrections = req.body?.corrections || [];
  const points = Number(req.body?.points);
  if (!db.prepare('SELECT id FROM levels WHERE id=? AND type IN (?,?)').get(levelId, 'cv', 'letter') || !blockRef || !label || !Array.isArray(corrections) || corrections.length < 1 || corrections.length > 10 || corrections.some((item) => typeof item !== 'string' || item.length > 500) || !Number.isInteger(points) || points < 1 || points > 20) return fail(res, 400, 'Erreur ou corrections invalides.');
  const result = db.prepare('INSERT INTO cv_errors(level_id,block_ref,label,accepted_corrections_json,points) VALUES (?,?,?,?,?)').run(levelId, blockRef, label, JSON.stringify(corrections), points);
  emitState(); res.status(201).json({ id: Number(result.lastInsertRowid) });
});
app.delete('/api/admin/errors/:id', requireAdmin, (req, res) => {
  const result = db.prepare('DELETE FROM cv_errors WHERE id=?').run(Number(req.params.id));
  if (!result.changes) return fail(res, 404, 'Erreur introuvable.');
  emitState(); res.json({ ok: true });
});
app.put('/api/admin/levels/:id/config', requireAdmin, (req, res) => {
  const level = db.prepare('SELECT * FROM levels WHERE id=?').get(Number(req.params.id));
  const lines = req.body?.lines;
  if (!level || !['cv', 'letter'].includes(level.type) || !Array.isArray(lines) || lines.length < 1 || lines.length > 30 || lines.some((line) => typeof line !== 'string' || !line.trim() || line.length > 500)) return fail(res, 400, 'Le contenu doit comporter de 1 à 30 lignes (500 caractères chacune).');
  db.prepare('UPDATE levels SET config_json=? WHERE id=?').run(JSON.stringify({ lines: lines.map((line) => line.trim()) }), level.id);
  emitState(); res.json({ ok: true });
});
app.post('/api/admin/focus/:id/revoke', requireAdmin, (req, res) => {
  const event = db.prepare('SELECT * FROM focus_events WHERE id=?').get(Number(req.params.id));
  if (!event) return fail(res, 404, 'Événement introuvable.');
  db.prepare('UPDATE focus_events SET penalty=0 WHERE id=?').run(event.id);
  updateGroupTotals(event.group_id); emitState(); res.json({ ok: true });
});
app.post('/api/admin/letters/:id/rate', requireAdmin, (req, res) => {
  if (db.prepare('SELECT 1 FROM finale WHERE id=1').get()) return fail(res, 409, 'Le classement final a déjà été publié.');
  const submission = db.prepare(`SELECT s.* FROM submissions s JOIN levels l ON l.id=s.level_id
    WHERE s.id=? AND l.type='letter'`).get(Number(req.params.id));
  const payload = parseJson(submission?.payload_json);
  if (payload.status !== 'submitted') return fail(res, 404, 'Lettre remise introuvable.');
  if (req.body?.revision !== payload.revision) return fail(res, 409, 'La lettre a changé. Relisez la dernière version avant de la noter.');
  const { marks, feedback = '' } = req.body;
  if (!marks || typeof feedback !== 'string' || feedback.length > 2000 || letterRubric.some(({ key, max }) =>
    !Number.isInteger(marks[key]) || marks[key] < 0 || marks[key] > max
  )) return fail(res, 400, 'Attribuez une note entière de 0 à 5 pour chaque critère.');
  const scores = Object.fromEntries(letterRubric.map(({ key }) => [key, marks[key]]));
  const total = Object.values(scores).reduce((sum, mark) => sum + mark, 0);
  upsertSubmission(submission.group_id, submission.level_id, { ...payload, rating: { marks: scores, total, feedback: feedback.trim() } }, total);
  emitState();
  res.json({ score: total });
});
app.post('/api/admin/inbox/:id/rate', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const ratings = req.body?.ratings;
  if (!ratings || ['subject', 'tone', 'attachments'].some((key) => !Number.isInteger(ratings[key]) || ratings[key] < 0 || ratings[key] > 5)) return fail(res, 400, 'Trois notes de 0 à 5 sont requises.');
  const email = db.prepare('SELECT * FROM inbox WHERE id=?').get(id);
  if (!email) return fail(res, 404, 'Mail introuvable.');
  const score = ratings.subject + ratings.tone + ratings.attachments;
  const old = parseJson(email.admin_rating_json, {});
  db.prepare('UPDATE inbox SET admin_rating_json=? WHERE id=?').run(JSON.stringify(ratings), id);
  const previous = (old.subject || 0) + (old.tone || 0) + (old.attachments || 0);
  db.prepare('INSERT INTO bonus_events(group_id,level_id,type,points) VALUES (?,?,?,?)').run(email.group_id, null, 'recruiter', score - previous);
  updateGroupTotals(email.group_id); emitState(); res.json({ score });
});
app.post('/api/admin/session/reset', requireAdmin, (_req, res) => {
  const attachments = db.transaction(() => {
    const files = db.prepare('SELECT cv_path,letter_path FROM inbox').all();
    db.prepare('DELETE FROM groups').run();
    db.prepare('DELETE FROM finale').run();
    db.prepare('DELETE FROM runway_show').run();
    const resetLevel = db.prepare("UPDATE levels SET status='locked', duration_sec=?, started_at=NULL, paused_at=NULL WHERE id=?");
    for (const level of db.prepare('SELECT id,type,duration_sec FROM levels').all()) {
      resetLevel.run(missionDurations[level.type] ?? level.duration_sec, level.id);
    }
    return files;
  })();
  reopened.clear();
  focusStarts.clear();
  for (const socket of io.sockets.sockets.values()) {
    if (socket.data.groupId) socket.disconnect(true);
  }
  groupSockets.clear();

  let attachmentsNotDeleted = 0;
  for (const file of new Set(attachments.flatMap(({ cv_path, letter_path }) => [cv_path, letter_path]).filter(Boolean))) {
    try {
      if (path.basename(file) !== file) throw new Error('Nom de pièce jointe invalide');
      fs.rmSync(path.join(uploadDir, file), { force: true });
    } catch (error) {
      attachmentsNotDeleted++;
      console.error('Suppression de pièce jointe impossible', error.message);
    }
  }
  emitState();
  res.json({ ok: true, attachmentsNotDeleted });
});
app.post('/api/admin/runway/start', requireAdmin, (_req, res) => {
  if (db.prepare('SELECT 1 FROM finale WHERE id=1').get()) return fail(res, 409, 'Le classement final a déjà été publié.');
  if (getRunway()?.active) return fail(res, 409, 'Le défilé est déjà en direct.');
  const lineup = runwayCandidates();
  if (!lineup.length) return fail(res, 409, 'Il faut au moins un personnage enregistré.');
  endRunway();
  const level = currentLevel();
  const running = level?.status === 'running' ? level : null;
  const now = Date.now();
  db.transaction(() => {
    if (running) db.prepare("UPDATE levels SET status='paused', duration_sec=?, started_at=NULL, paused_at=? WHERE id=?").run(getRemaining(running), now, running.id);
    db.prepare(`INSERT INTO runway_show(id,started_at,lineup_json,resume_level_id) VALUES (1,?,?,?)
      ON CONFLICT(id) DO UPDATE SET started_at=excluded.started_at, stopped_at=NULL, lineup_json=excluded.lineup_json, resume_level_id=excluded.resume_level_id`).run(now + 1200, JSON.stringify(lineup), running?.id || null);
  })();
  focusStarts.clear();
  emitState();
  res.json({ runway: getRunway() });
});
app.post('/api/admin/runway/stop', requireAdmin, (_req, res) => {
  endRunway();
  emitState();
  res.json({ ok: true });
});
app.post('/api/admin/runway/:id/rate', requireAdmin, (req, res) => {
  if (db.prepare('SELECT 1 FROM finale WHERE id=1').get()) return fail(res, 409, 'Le classement final a déjà été publié.');
  const groupId = Number(req.params.id);
  const score = req.body?.score;
  if (!Number.isInteger(score) || score < 0 || score > 10) return fail(res, 400, 'Attribuez une note entière de 0 à 10.');
  if (!getRunway()?.lineup.some(({ id }) => id === groupId) || !db.prepare('SELECT id FROM groups WHERE id=?').get(groupId)) {
    return fail(res, 404, 'Ce personnage ne participe pas au défilé.');
  }
  db.transaction(() => {
    db.prepare("DELETE FROM bonus_events WHERE group_id=? AND type='runway'").run(groupId);
    db.prepare("INSERT INTO bonus_events(group_id,type,points) VALUES (?,'runway',?)").run(groupId, score);
    updateGroupTotals(groupId);
  })();
  emitState();
  res.json({ score });
});
app.post('/api/admin/reset-group/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const group = db.prepare('SELECT * FROM groups WHERE id=?').get(id);
  if (!group) return fail(res, 404, 'Groupe introuvable.');
  const mailFiles = db.prepare('SELECT cv_path,letter_path FROM inbox WHERE group_id=?').all(id);
  const clear = db.transaction(() => {
    db.prepare('UPDATE topics SET taken_by_group_id=NULL WHERE taken_by_group_id=?').run(id);
    db.prepare('DELETE FROM submissions WHERE group_id=?').run(id);
    db.prepare('DELETE FROM mission_handins WHERE group_id=?').run(id);
    db.prepare('DELETE FROM focus_events WHERE group_id=?').run(id);
    db.prepare('DELETE FROM bonus_events WHERE group_id=?').run(id);
    db.prepare('DELETE FROM inbox WHERE group_id=?').run(id);
    db.prepare('DELETE FROM badges WHERE group_id=?').run(id);
    db.prepare("UPDATE groups SET total_score=0,penalty_total=0,session_id=NULL,name=?,members_json=?,avatar_json='null' WHERE id=?").run(`Équipe ${id}`, '[]', id);
  });
  clear();
  for (const key of reopened) if (key.endsWith(`:${id}`)) reopened.delete(key);
  for (const mail of mailFiles) for (const file of [mail.cv_path, mail.letter_path]) if (file) fs.rmSync(path.join(uploadDir, file), { force: true });
  emitState(); res.json({ ok: true });
});
app.post('/api/admin/release/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  db.prepare('UPDATE groups SET session_id=NULL WHERE id=?').run(id);
  for (const key of focusStarts.keys()) if (key.startsWith(`${id}:`)) focusStarts.delete(key);
  for (const socketId of groupSockets.get(id) || []) io.sockets.sockets.get(socketId)?.disconnect(true);
  emitState(); res.json({ ok: true });
});
app.post('/api/admin/demo', requireAdmin, (req, res) => {
  const action = String(req.body?.action || '');
  if (action === 'create') {
    const made = [];
    for (let i = 1; i <= 5; i++) {
      const code = `DEMO0${i}`;
      const found = db.prepare('SELECT id FROM groups WHERE code=?').get(code);
      if (!found) made.push(db.prepare('INSERT INTO groups(code,name,members_json) VALUES (?,?,?)').run(code, `Démo ${i}`, JSON.stringify([`Membre ${i}A`, `Membre ${i}B`])).lastInsertRowid);
    }
    const keyword = db.prepare('SELECT * FROM levels WHERE type=?').get('keywords');
    const email = db.prepare('SELECT * FROM levels WHERE type=?').get('email');
    const topics = db.prepare('SELECT * FROM levels WHERE type=?').get('topics');
    const exampleTopics = db.prepare('SELECT id FROM topics WHERE taken_by_group_id IS NULL ORDER BY id').all();
    if (keyword) for (const groupId of made) upsertSubmission(groupId, keyword.id, { text: 'communication\nexcel\nanalyse de données' }, 0);
    const mailInsert = db.prepare('INSERT OR IGNORE INTO inbox(group_id,subject,body) VALUES (?,?,?)');
    made.forEach((groupId, index) => {
      mailInsert.run(groupId, 'Candidature — simulation', `Bonjour,\n\nJe vous adresse ma candidature pour rejoindre votre équipe. Cette simulation permet de vérifier la réception des mails.\n\nCordialement,\nÉquipe démo ${index + 1}`);
      if (topics && exampleTopics[index]) {
        db.prepare('UPDATE topics SET taken_by_group_id=? WHERE id=?').run(groupId, exampleTopics[index].id);
        upsertSubmission(groupId, topics.id, { topic_id: exampleTopics[index].id }, 0);
        markHandedIn(groupId, topics.id);
      }
    });
    if (made.length && topics) {
      db.prepare('INSERT INTO focus_events(group_id,level_id,type,duration_sec,penalty) VALUES (?,?,?,?,?)').run(made[0], topics.id, 'blur', 18, 3);
      updateGroupTotals(made[0]);
    }
    emitState(); return res.json({ created: made.length });
  }
  if (action === 'delete') {
    const ids = db.prepare("SELECT id FROM groups WHERE code LIKE 'DEMO0_'").all().map((g) => g.id);
    const remove = db.transaction(() => ids.forEach((id) => {
      db.prepare('UPDATE topics SET taken_by_group_id=NULL WHERE taken_by_group_id=?').run(id);
      db.prepare('DELETE FROM groups WHERE id=?').run(id);
    }));
    remove(); emitState(); return res.json({ deleted: ids.length });
  }
  fail(res, 400, 'Action de démo invalide.');
});
app.get('/api/admin/leaderboard.csv', requireAdmin, (req, res) => {
  const groups = db.prepare(`SELECT g.name,g.total_score,g.penalty_total
    FROM groups g ORDER BY g.total_score-g.penalty_total DESC`).all();
  const csv = ['Rang,Équipe,Score,Malus,Final', ...groups.map((g, i) => `${i + 1},"${String(g.name || '').replace(/"/g, '""')}",${g.total_score},${g.penalty_total},${g.total_score - g.penalty_total}`)].join('\r\n');
  res.setHeader('content-type', 'text/csv; charset=utf-8');
  res.setHeader('content-disposition', 'attachment; filename="career-quest-classement.csv"');
  res.send('\ufeff' + csv);
});
app.post('/api/admin/finish', requireAdmin, (req, res) => {
  const published = db.prepare('SELECT podium_json FROM finale WHERE id=1').get();
  if (published) return res.json({ podium: parseJson(published.podium_json, []) });
  const unfinished = db.prepare("SELECT COUNT(*) AS n FROM levels WHERE status<>'closed'").get().n;
  if (unfinished) return fail(res, 409, 'Terminez toutes les missions avant la révélation finale.');
  const runway = getRunway();
  if (runway?.active) return fail(res, 409, 'Attendez la fin du défilé avant de révéler le podium.');
  const needsRunwayMark = db.prepare("SELECT 1 FROM groups WHERE id=? AND NOT EXISTS (SELECT 1 FROM bonus_events WHERE group_id=groups.id AND type='runway')");
  if (runway?.lineup.some(({ id }) => needsRunwayMark.get(id))) return fail(res, 409, 'Notez les personnages du défilé avant de révéler le podium.');
  const ungradedLetters = db.prepare(`SELECT COUNT(*) AS n FROM submissions s JOIN levels l ON l.id=s.level_id
    WHERE l.type='letter' AND json_extract(s.payload_json, '$.status')='submitted'
      AND json_type(s.payload_json, '$.rating') IS NULL`).get().n;
  if (ungradedLetters) return fail(res, 409, 'Notez les lettres de motivation remises avant de révéler le podium.');
  const ungraded = db.prepare("SELECT COUNT(*) AS n FROM inbox WHERE admin_rating_json='{}'").get().n;
  if (ungraded) return fail(res, 409, 'Notez les candidatures reçues avant de révéler le podium.');
  const rankings = db.prepare(`SELECT id,name,avatar_json,total_score-penalty_total AS final FROM groups
    WHERE json_array_length(members_json)>0 OR EXISTS (SELECT 1 FROM submissions WHERE group_id=groups.id)
    ORDER BY final DESC, id`).all();
  if (!rankings.length) return fail(res, 409, 'Aucune équipe n’a participé à l’atelier.');
  const podium = rankings.map(({ avatar_json, ...group }, index) => ({
    ...group, avatar: parseJson(avatar_json, null), rank: rankings.findIndex((entry) => entry.final === group.final) + 1
  }));
  db.transaction(() => {
    const award = db.prepare('INSERT OR IGNORE INTO badges(group_id,badge_key) VALUES (?,?)');
    const add = db.transaction(() => {
      const keywordHunter = db.prepare(`SELECT s.group_id FROM submissions s JOIN levels l ON l.id=s.level_id WHERE l.type='keywords' ORDER BY s.score DESC LIMIT 1`).get();
      if (keywordHunter) award.run(keywordHunter.group_id, 'Chasseur de mots-clés');
      const cv = db.prepare(`SELECT g.id,MAX(s.score) AS score FROM groups g JOIN submissions s ON s.group_id=g.id JOIN levels l ON l.id=s.level_id WHERE l.type='cv' GROUP BY g.id ORDER BY score DESC LIMIT 1`).get();
      if (cv) award.run(cv.id, 'Œil de lynx');
      const clean = db.prepare('SELECT id FROM groups WHERE penalty_total=0');
      for (const group of clean.all()) award.run(group.id, 'Fair-play');
      const corrections = db.prepare(`SELECT l.id,l.type,s.payload_json
        FROM levels l JOIN submissions s ON s.level_id=l.id
        WHERE s.group_id=? AND l.type IN ('cv','letter')`);
      for (const group of rankings) {
        const documents = corrections.all(group.id);
        if (documents.length === 2 && documents.every((document) => {
          const payload = parseJson(document.payload_json);
          if (document.type === 'letter' && payload.status) return payload.rating?.total === letterMaxScore;
          const errors = correctionErrors(document, group.id);
          return errors.length > 0 && payload.result?.correct?.length === errors.length;
        })) award.run(group.id, 'Sans faute');
      }
    });
    add();
    db.prepare('INSERT INTO finale(id,podium_json) VALUES (1,?)').run(JSON.stringify(podium));
  })();
  emitState(); res.json({ podium });
});

io.use((socket, next) => {
  const { groupToken, adminToken } = socket.handshake.auth || {};
  if (adminToken && adminTokens.has(adminToken)) { socket.data.admin = true; socket.data.adminToken = adminToken; return next(); }
  if (groupToken) {
    const group = db.prepare('SELECT id FROM groups WHERE session_id=?').get(groupToken);
    if (group) { socket.data.groupId = group.id; return next(); }
  }
  next(new Error('Unauthorized'));
});
io.on('connection', (socket) => {
  if (socket.data.admin) socket.join('admins');
  if (socket.data.groupId) {
    const sockets = groupSockets.get(socket.data.groupId) || new Set();
    sockets.add(socket.id); groupSockets.set(socket.data.groupId, sockets);
  }
  socket.emit('state', socket.data.admin ? { ...snapshot(), groups: adminGroups() } : snapshot());
  socket.on('disconnect', () => {
    const id = socket.data.groupId;
    if (id && groupSockets.has(id)) {
      groupSockets.get(id).delete(socket.id);
      if (!groupSockets.get(id).size) groupSockets.delete(id);
      emitState();
    }
  });
});

const dist = path.resolve('dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: dist }));
}
if (process.env.TEST_MODE !== 'true') setInterval(() => {
  const runway = getRunway();
  if (runway && !runway.active) endRunway();
  const level = currentLevel();
  if (level?.status === 'running' && getRemaining(level) <= 0) closeLevel(level);
  else emitState();
}, 1000).unref();

if (process.env.TEST_MODE !== 'true') server.listen(PORT, process.env.HOST || '0.0.0.0', () => {
  const addresses = Object.values(os.networkInterfaces()).flat().filter((item) => item?.family === 'IPv4' && !item.internal).map((item) => item.address);
  console.log(`Career Quest API : http://localhost:${PORT}`);
  for (const address of addresses) console.log(`Accès réseau : http://${address}:5173`);
});

export { app, server, db };
