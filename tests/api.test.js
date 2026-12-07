import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { skillsFromDescription } from '../server/offerKits.js';
import { defaultAvatar } from '../avatar.js';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'career-quest-test-'));
process.env.TEST_MODE = 'true';
process.env.DATABASE_PATH = path.join(tempDir, 'test.sqlite');
process.env.UPLOAD_PATH = path.join(tempDir, 'uploads');
const { server, db } = await import('../server/index.js');
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
let adminToken;
let groups;
let sessions;

async function api(url, { method = 'GET', body, token, admin } = {}) {
  const headers = {};
  if (body) headers['content-type'] = 'application/json';
  if (token) headers['x-group-session'] = token;
  if (admin) headers['x-admin-token'] = admin;
  const response = await fetch(`${base}${url}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { response, data: await response.json() };
}

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  db.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('un code groupe garde une session unique et le sujet est verrouillé atomiquement', async () => {
  const login = await api('/api/admin/login', { method: 'POST', body: { password: process.env.ADMIN_PASSWORD || 'career2026' } });
  assert.equal(login.response.status, 200);
  adminToken = login.data.token;

  const created = await api('/api/admin/groups', { method: 'POST', body: { count: 2 }, admin: adminToken });
  assert.equal(created.response.status, 201);
  groups = created.data.groups;

  const first = await api('/api/groups/join', { method: 'POST', body: { code: groups[0].code } });
  const secondDevice = await api('/api/groups/join', { method: 'POST', body: { code: groups[0].code } });
  assert.equal(first.response.status, 200);
  assert.equal(secondDevice.response.status, 409);
  const sameDevice = await api('/api/groups/join', { method: 'POST', body: { code: groups[0].code, session: first.data.token } });
  assert.equal(sameDevice.response.status, 200);

  const other = await api('/api/groups/join', { method: 'POST', body: { code: groups[1].code } });
  sessions = [first.data.token, other.data.token];
  const avatar = { ...defaultAvatar, body: 2, hair: 12, skin: 3, suit: 4, accessory: 5, outfit: 13, hairColor: 3, makeup: 4, shoes: 2, pose: 3,
    gender: 1, eyeColor: 2, brows: 3, facialHair: 1, lipColor: 3, eyeMakeup: 4, cheeks: 2 };
  const profile = await api('/api/group/profile', { method: 'POST', body: { name: 'Les Pilotes', members: ['Lina'], avatar, submit: true }, token: sessions[0] });
  assert.equal(profile.response.status, 200);
  assert.deepEqual((await api('/api/state', { token: sessions[0] })).data.me.avatar, avatar);
  const start = await api('/api/admin/levels/2/action', { method: 'POST', body: { action: 'start' }, admin: adminToken });
  assert.equal(start.response.status, 200);
  const topic = db.prepare('SELECT id FROM topics ORDER BY id LIMIT 1').get();
  const attempts = await Promise.all(groups.map((group, index) => api(`/api/group/topics/${topic.id}`, { method: 'POST', token: sessions[index] })));
  assert.deepEqual(attempts.map((attempt) => attempt.response.status).sort(), [200, 409]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM topics WHERE taken_by_group_id IS NOT NULL').get().n, 1);
  assert.equal(db.prepare('SELECT score FROM submissions WHERE level_id=2').get().score, 0);
  const loser = attempts.findIndex(({ response }) => response.status === 409);
  const otherTopic = db.prepare('SELECT id FROM topics WHERE id<>? ORDER BY id LIMIT 1').get(topic.id);
  assert.equal((await api(`/api/group/topics/${otherTopic.id}`, { method: 'POST', token: sessions[loser] })).response.status, 200);

  const anonymousState = await api('/api/state');
  assert.deepEqual(anonymousState.data.groups, []);
  assert.equal((await api('/api/state', { token: 'expired-session' })).response.status, 401);
  assert.equal(anonymousState.data.topics.length, 7);
  assert.ok(anonymousState.data.topics.every((offer) => offer.brand.logo && offer.brand.recruiter));
  assert.ok(anonymousState.data.topics.every((offer) => skillsFromDescription(offer.description).length === 10));
  assert.ok(anonymousState.data.topics.some((offer) => offer.pfe_subject.includes('DevSecOps') && offer.description.includes('SBOM')));
  await api('/api/admin/levels/2/action', { method: 'POST', body: { action: 'next' }, admin: adminToken });
  const keywordState = (await api('/api/state', { token: sessions[0] })).data;
  const chosenTopic = keywordState.topics.find((offer) => offer.taken_by_group_id === groups[0].id);
  const keyword = chosenTopic.id === topic.id ? 'Python' : 'SIEM';
  assert.equal(keywordState.me.keywordChallenge.count, 10);
  assert.equal(keywordState.me.keywordChallenge.questions.length, 10);
  const correctQuiz = await api('/api/group/ats-quiz', { method: 'POST', body: { index: 0, answer: true }, token: sessions[0] });
  assert.equal(correctQuiz.data.correct, true);
  assert.ok(chosenTopic.description.includes(correctQuiz.data.hint));
  const wrongQuiz = await api('/api/group/ats-quiz', { method: 'POST', body: { index: 1, answer: true }, token: sessions[0] });
  assert.deepEqual(wrongQuiz.data, { correct: false, hint: null });
  assert.equal((await api('/api/state', { token: sessions[0] })).data.me.total_score, 0);
  const draft = await api('/api/group/submissions/keywords', { method: 'PUT', body: { text: `${keyword}\nDocker` }, token: sessions[0] });
  assert.equal(draft.response.status, 200);
  assert.equal(draft.data.score, 2);
  assert.equal(db.prepare('SELECT score FROM submissions WHERE group_id=? AND level_id=3').get(groups[0].id).score, 2);
  const draftState = await api('/api/state', { token: sessions[0] });
  assert.equal(draftState.data.me.submissions[3].payload.result, undefined);
  assert.deepEqual(draftState.data.me.submissions[3].payload.quiz[0], correctQuiz.data);
  assert.equal(draftState.data.me.total_score, 2);
  assert.equal(draftState.data.me.handIns[3], undefined);
  assert.equal((await api('/api/group/submissions/keywords', { method: 'PUT', body: { text: keyword, submit: true }, token: sessions[0] })).response.status, 200);
  assert.equal((await api('/api/group/submissions/keywords', { method: 'PUT', body: { text: 'Docker' }, token: sessions[0] })).response.status, 409);
  await api('/api/admin/levels/3/action', { method: 'POST', body: { action: 'stop' }, admin: adminToken });
  const closedState = await api('/api/state', { token: sessions[0] });
  assert.deepEqual(closedState.data.me.submissions[3].payload.result.found, [keyword]);
  assert.equal(closedState.data.me.submissions[3].score, 2);
  for (const id of [1, 4, 5, 6]) {
    assert.equal((await api(`/api/admin/levels/${id}/action`, { method: 'POST', body: { action: 'start' }, admin: adminToken })).response.status, 200);
    if (id === 1) {
      const show = await api('/api/admin/runway/start', { method: 'POST', admin: adminToken });
      assert.equal(show.response.status, 200);
      assert.deepEqual(show.data.runway.lineup, [{ id: groups[0].id, name: 'Les Pilotes', avatar }]);
      const viewers = (await api('/api/state', { token: sessions[1] })).data;
      assert.equal(viewers.currentLevel.status, 'paused');
      assert.equal(viewers.runway.startedAt, show.data.runway.startedAt);
      assert.equal(viewers.runway.active, true);
      assert.equal((await api('/api/state')).data.runway, undefined);
      assert.equal((await api('/api/admin/runway/stop', { method: 'POST', admin: adminToken })).response.status, 200);
      assert.equal((await api('/api/state', { token: sessions[0] })).data.currentLevel.status, 'running');
    }
    if (id === 4) {
      const [{ data: firstCv }, { data: secondCv }] = await Promise.all(sessions.map((token) => api('/api/state', { token })));
      assert.notEqual(firstCv.me.cv.candidate, secondCv.me.cv.candidate);
      const titleOptions = firstCv.me.cv.blocks.find((block) => block.id === '1');
      assert.equal(titleOptions.repair, undefined);
      const correctTitle = titleOptions.options.find((option) => option.startsWith('Candidature au stage PFE'));
      const cv = { answers: [{ block_ref: '1', correction: correctTitle }, { block_ref: '2', correction: 'incorrect' }] };
      for (let attempt = 0; attempt < 2; attempt++) {
        const correction = await api('/api/group/submissions/cv', { method: 'PUT', body: cv, token: sessions[0] });
        assert.equal(correction.data.score, 2);
      }
      assert.equal((await api('/api/state', { token: sessions[0] })).data.me.total_score, 4);
      assert.equal((await api('/api/group/submissions/cv', { method: 'PUT', body: { ...cv, submit: true }, token: sessions[0] })).response.status, 200);
      assert.equal((await api('/api/group/submissions/cv', { method: 'PUT', body: cv, token: sessions[0] })).response.status, 409);
    }
    if (id === 5) {
      const body = { text: 'Madame, Monsieur, je souhaite rejoindre votre équipe pour mon stage PFE.', status: 'draft' };
      assert.equal((await api('/api/group/submissions/letter', { method: 'PUT', body, token: sessions[0] })).data.status, 'draft');
      assert.equal((await api('/api/group/submissions/letter', { method: 'PUT', body, token: sessions[1] })).data.status, 'draft');
      assert.equal((await api('/api/group/submissions/letter', { method: 'PUT', body: { ...body, status: 'submitted' }, token: sessions[0] })).data.status, 'submitted');
      assert.equal((await api('/api/state', { token: sessions[0] })).data.me.total_score, 4);
    }
    if (id === 6) {
      const message = { subject: 'Candidature · PFE', body: 'Bonjour, voici ma candidature.' };
      const ready = (await api('/api/state', { token: sessions[0] })).data.me.applicationDocuments;
      assert.match(ready.cv.blocks[0].text, /^Candidature au stage PFE/);
      assert.match(ready.letter, /je souhaite rejoindre votre équipe/);
      assert.equal((await api('/api/group/mail', { method: 'POST', body: message, token: sessions[1] })).response.status, 409);
      const mail = await api('/api/group/mail', { method: 'POST', body: message, token: sessions[0] });
      assert.equal(mail.response.status, 201);
      assert.equal((await api(`/api/admin/inbox/${mail.data.id}/rate`, { method: 'POST', body: { ratings: { subject: 0, tone: 0, attachments: 0 } }, admin: adminToken })).response.status, 200);
      assert.equal((await api('/api/group/mail', { method: 'POST', body: message, token: sessions[0] })).data.id, mail.data.id);
      const sent = (await api('/api/admin/dashboard', { admin: adminToken })).data.inbox.find(({ id }) => id === mail.data.id);
      assert.deepEqual(sent.cv_document, ready.cv);
      assert.equal(sent.letter_text, ready.letter);
      assert.equal(sent.cv_path, null);
      assert.equal(sent.letter_path, null);
      assert.notEqual(sent.admin_rating_json, '{}');
    }
    assert.equal((await api(`/api/admin/levels/${id}/action`, { method: 'POST', body: { action: 'stop' }, admin: adminToken })).response.status, 200);
  }
  assert.equal((await api('/api/admin/finish', { method: 'POST', admin: adminToken })).response.status, 409);
  const dashboard = (await api('/api/admin/dashboard', { admin: adminToken })).data;
  assert.deepEqual(dashboard.handIns.filter(({ group_id }) => group_id === groups[0].id).map(({ level_id }) => level_id).sort(), [1, 2, 3, 4, 5, 6]);
  assert.equal(dashboard.handIns.some(({ group_id, level_id }) => group_id === groups[1].id && level_id === 5), false);
  const letter = dashboard.submissions.find(({ type, group_id }) => type === 'letter' && group_id === groups[0].id);
  const gradeEndpoint = `/api/admin/letters/${letter.id}/rate`;
  const grade = { revision: letter.payload.revision, marks: { fit: 4, evidence: 3, structure: 4, writing: 5 }, feedback: 'Ajoutez un exemple concret.' };
  assert.equal((await api(gradeEndpoint, { method: 'POST', body: grade, token: sessions[0] })).response.status, 401);
  assert.equal((await api(gradeEndpoint, { method: 'POST', body: { ...grade, revision: 'stale' }, admin: adminToken })).response.status, 409);
  assert.equal((await api(gradeEndpoint, { method: 'POST', body: grade, admin: adminToken })).data.score, 16);
  assert.equal((await api(gradeEndpoint, { method: 'POST', body: { ...grade, marks: { ...grade.marks, evidence: 4 } }, admin: adminToken })).data.score, 17);
  const gradedState = (await api('/api/state', { token: sessions[0] })).data.me;
  assert.equal(gradedState.total_score, 21);
  assert.deepEqual(Object.keys(gradedState.handIns), ['1', '2', '3', '4', '5', '6']);
  assert.equal(gradedState.submissions[5].payload.rating.feedback, grade.feedback);
  const runwayRating = `/api/admin/runway/${groups[0].id}/rate`;
  assert.equal((await api(runwayRating, { method: 'POST', body: { score: 9 }, token: sessions[0] })).response.status, 401);
  assert.equal((await api(runwayRating, { method: 'POST', body: { score: 11 }, admin: adminToken })).response.status, 400);
  assert.equal((await api(runwayRating, { method: 'POST', body: { score: 8 }, admin: adminToken })).data.score, 8);
  assert.equal((await api(runwayRating, { method: 'POST', body: { score: 9 }, admin: adminToken })).data.score, 9);
  assert.equal((await api('/api/state', { token: sessions[0] })).data.me.total_score, 30);
  const finale = await api('/api/admin/finish', { method: 'POST', admin: adminToken });
  assert.equal(finale.response.status, 200);
  assert.deepEqual(finale.data.podium[0], { id: groups[0].id, name: 'Les Pilotes', final: 30, avatar, rank: 1 });
  assert.equal((await api(gradeEndpoint, { method: 'POST', body: grade, admin: adminToken })).response.status, 409);
  assert.deepEqual((await api('/api/state', { token: sessions[1] })).data.podium, finale.data.podium);
  await api('/api/group/logout', { method: 'POST', token: sessions[1] });
  assert.equal((await api('/api/state', { token: sessions[1] })).response.status, 401);

  const upload = 'test-cv.pdf';
  const uploadPath = path.join(process.env.UPLOAD_PATH, upload);
  fs.writeFileSync(uploadPath, '%PDF-1.4');
  db.prepare('UPDATE inbox SET cv_path=? WHERE group_id=?').run(upload, groups[0].id);
  db.prepare('UPDATE levels SET duration_sec=42 WHERE id=1').run();
  assert.equal((await api('/api/admin/session/reset', { method: 'POST', token: sessions[0] })).response.status, 401);
  assert.equal((await api('/api/admin/session/reset', { method: 'POST', admin: adminToken })).data.attachmentsNotDeleted, 0);
  assert.equal(fs.existsSync(uploadPath), false);
  assert.equal((await api('/api/state', { token: sessions[0] })).response.status, 401);
  assert.equal((await api('/api/groups/join', { method: 'POST', body: { code: groups[0].code } })).response.status, 404);

  const resetState = (await api('/api/admin/dashboard', { admin: adminToken })).data;
  assert.equal(resetState.currentLevel, null);
  assert.equal(resetState.podium, null);
  assert.equal(resetState.runway, null);
  assert.deepEqual(resetState.groups, []);
  assert.deepEqual(resetState.submissions, []);
  assert.deepEqual(resetState.handIns, []);
  assert.deepEqual(resetState.inbox, []);
  assert.equal(resetState.topics.length, 7);
  assert.ok(resetState.topics.every((offer) => offer.taken_by_group_id === null));
  assert.ok(resetState.keywordBank.length > 0 && resetState.cvErrors.length > 0);
  assert.ok(resetState.levels.every((level) => level.status === 'locked'));
  assert.equal(resetState.levels[0].duration_sec, 300);
  assert.equal((await api('/api/admin/levels/1/action', { method: 'POST', body: { action: 'start' }, admin: adminToken })).response.status, 200);
  assert.equal((await api('/api/admin/levels/1/action', { method: 'POST', body: { action: 'pause' }, admin: adminToken })).response.status, 200);
});
