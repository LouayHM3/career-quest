import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { formatOffer, technicalOffers } from './offers.js';

const databasePath = path.resolve(process.env.DATABASE_PATH || 'data/career-quest.sqlite');
fs.mkdirSync(path.dirname(databasePath), { recursive: true });
export const db = new Database(databasePath);
export const missionDurations = { profile: 300, topics: 180, keywords: 240, cv: 360, letter: 360, email: 300 };
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS groups(
 id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT UNIQUE, logo_path TEXT,
 members_json TEXT NOT NULL DEFAULT '[]', total_score INTEGER NOT NULL DEFAULT 0,
 penalty_total INTEGER NOT NULL DEFAULT 0, session_id TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS levels(
 id INTEGER PRIMARY KEY, "order" INTEGER NOT NULL UNIQUE, type TEXT NOT NULL, title TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'locked', duration_sec INTEGER NOT NULL DEFAULT 300,
 started_at INTEGER, paused_at INTEGER, config_json TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS submissions(
 id INTEGER PRIMARY KEY, group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
 level_id INTEGER NOT NULL REFERENCES levels(id) ON DELETE CASCADE, payload_json TEXT NOT NULL,
 score INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(group_id,level_id)
);
CREATE TABLE IF NOT EXISTS topics(
 id INTEGER PRIMARY KEY, company TEXT NOT NULL, pfe_subject TEXT NOT NULL, taken_by_group_id INTEGER UNIQUE REFERENCES groups(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS keyword_bank(
 id INTEGER PRIMARY KEY, level_id INTEGER NOT NULL REFERENCES levels(id) ON DELETE CASCADE,
 keyword TEXT NOT NULL, aliases_json TEXT NOT NULL DEFAULT '[]', points INTEGER NOT NULL DEFAULT 1, is_decoy INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS cv_errors(
 id INTEGER PRIMARY KEY, level_id INTEGER NOT NULL REFERENCES levels(id) ON DELETE CASCADE,
 block_ref TEXT NOT NULL, label TEXT NOT NULL, accepted_corrections_json TEXT NOT NULL DEFAULT '[]', points INTEGER NOT NULL DEFAULT 1,
 UNIQUE(level_id,block_ref)
);
CREATE TABLE IF NOT EXISTS focus_events(
 id INTEGER PRIMARY KEY, group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
 level_id INTEGER NOT NULL REFERENCES levels(id) ON DELETE CASCADE, type TEXT NOT NULL, duration_sec INTEGER NOT NULL DEFAULT 0,
 penalty INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS inbox(
 id INTEGER PRIMARY KEY, group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
 subject TEXT NOT NULL, body TEXT NOT NULL, cv_path TEXT, letter_path TEXT, received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 admin_rating_json TEXT NOT NULL DEFAULT '{}', cv_document_json TEXT, letter_text TEXT
);
CREATE TABLE IF NOT EXISTS badges(
 id INTEGER PRIMARY KEY, group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE, badge_key TEXT NOT NULL,
 awarded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(group_id,badge_key)
);
CREATE TABLE IF NOT EXISTS bonus_events(
 id INTEGER PRIMARY KEY, group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
 level_id INTEGER REFERENCES levels(id), type TEXT NOT NULL, points INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS finale(
 id INTEGER PRIMARY KEY CHECK(id=1), podium_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS runway_show(
 id INTEGER PRIMARY KEY CHECK(id=1), started_at INTEGER NOT NULL, stopped_at INTEGER, lineup_json TEXT NOT NULL,
 resume_level_id INTEGER REFERENCES levels(id)
);
`);

const inboxColumns = new Set(db.prepare('PRAGMA table_info(inbox)').all().map(({ name }) => name));
db.transaction(() => {
  if (!inboxColumns.has('cv_document_json')) db.exec('ALTER TABLE inbox ADD COLUMN cv_document_json TEXT');
  if (!inboxColumns.has('letter_text')) db.exec('ALTER TABLE inbox ADD COLUMN letter_text TEXT');
})();

if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='mission_handins'").get()) {
  db.transaction(() => {
    db.exec(`
      CREATE TABLE mission_handins(
        group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
        level_id INTEGER NOT NULL REFERENCES levels(id) ON DELETE CASCADE,
        submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(group_id, level_id)
      );
      INSERT INTO mission_handins(group_id,level_id,submitted_at)
        SELECT s.group_id,s.level_id,s.created_at FROM submissions s JOIN levels l ON l.id=s.level_id
        WHERE l.type IN ('topics','email')
          OR (l.type='letter' AND json_extract(s.payload_json,'$.status')='submitted')
          OR (l.status='closed' AND l.type IN ('keywords','cv'));
    `);
  })();
}

if (!db.prepare('PRAGMA table_info(groups)').all().some((column) => column.name === 'avatar_json')) {
  db.transaction(() => {
    db.exec("ALTER TABLE groups ADD COLUMN avatar_json TEXT NOT NULL DEFAULT 'null'");
    db.exec(`UPDATE submissions SET score=0 WHERE level_id IN (SELECT id FROM levels WHERE type='topics');
      DELETE FROM bonus_events WHERE type='speed';
      UPDATE groups SET total_score=
        COALESCE((SELECT SUM(score) FROM submissions WHERE group_id=groups.id),0) +
        COALESCE((SELECT SUM(points) FROM bonus_events WHERE group_id=groups.id),0);`);
  })();
}

export function seedIfEmpty() {
  if (db.prepare('SELECT COUNT(*) AS n FROM levels').get().n) return;
  const createLevel = db.prepare('INSERT INTO levels ("order",type,title,status,duration_sec,config_json) VALUES (?,?,?,?,?,?)');
  const levels = [
    ['profile', 'Votre équipe', '{}'],
    ['topics', 'Choisissez votre mission PFE', '{}'],
    ['keywords', 'Défi ATS : les mots-clés', '{}'],
    ['cv', 'Détectives du CV', JSON.stringify({ lines: ['Assistante marketing', 'COMPÉTANCES : Excel, analyse', 'Stage chez ACME — 2022 à 2021', 'Création des rapports mensuels', 'Photo de profil intégrée', 'Master Marketing — 2024'] })],
    ['letter', 'Lettre de motivation', JSON.stringify({ lines: ['Madame, Monsieur,', 'Je suis motivé et dynamique.', 'Votre entreprise est la meilleure.', 'Je cherche un emploi.', 'Je vous prie de croire en mes salutations distinguées.'] })],
    ['email', 'Envoi de la candidature', '{}']
  ];
  const insertLevels = db.transaction(() => levels.forEach(([type, title, config], i) =>
    createLevel.run(i + 1, type, title, 'locked', missionDurations[type], config)
  ));
  insertLevels();
  const keywordLevel = 3;
  const kws = [
    ['gestion de projet', ['pilotage de projet'], 4, 0], ['analyse de données', ['data analysis'], 5, 0],
    ['communication', [], 2, 0], ['excel', ['tableur'], 2, 0], ['travail en équipe', ['esprit d equipe'], 3, 0],
    ['gestion du temps', [], 2, 0], ['service client', [], 3, 0], ['seo', [], 4, 0],
    ['canva', [], 1, 0], ['crm', [], 4, 0], ['reporting', [], 3, 0], ['anglais', [], 2, 0],
    ['pêche sous-marine', [], 2, 1], ['astronomie', [], 2, 1], ['jonglage', [], 2, 1]
  ];
  const insertKeyword = db.prepare('INSERT INTO keyword_bank(level_id,keyword,aliases_json,points,is_decoy) VALUES (?,?,?,?,?)');
  kws.forEach(([word, aliases, points, decoy]) => insertKeyword.run(keywordLevel, word, JSON.stringify(aliases), points, decoy));
  const cvErrors = [
    [4, '1', 'Titre trop générique', ['Assistante marketing digital', 'Chargée de marketing digital'], 2],
    [4, '2', 'Faute d’orthographe', ['Compétences : Excel, analyse'], 2],
    [4, '3', 'Dates incohérentes', ['2021 à 2022', '2021-2022'], 2],
    [4, '4', 'Résultat non mesuré', ['Création de rapports mensuels ayant réduit le temps de reporting de 20 %'], 2],
    [4, '5', 'Photo inutile pour un ATS', ['Supprimer la photo'], 1],
    [4, '6', 'Titre de formation à préciser', ['Master en marketing — 2024'], 1],
    [5, '2', 'Formulation cliché', ['Je souhaite mettre mes compétences en marketing au service de vos campagnes.'], 2],
    [5, '3', 'Manque de précision', ['Vos projets de communication responsable correspondent à mon expérience en campagnes digitales.'], 2],
    [5, '4', 'Motivation trop vague', ['Je souhaite contribuer à vos projets de marketing digital grâce à mon expérience en analyse de données.'], 2],
    [5, '5', 'Formule de politesse à corriger', ['Je vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.'], 2],
    [5, '1', 'Accroche peu personnalisée', ['Madame, Monsieur, je vous adresse ma candidature au poste de chargé de marketing digital.'], 1]
  ];
  const insertError = db.prepare('INSERT INTO cv_errors(level_id,block_ref,label,accepted_corrections_json,points) VALUES (?,?,?,?,?)');
  cvErrors.forEach((row) => insertError.run(row[0], row[1], row[2], JSON.stringify(row[3]), row[4]));
}
seedIfEmpty();
db.transaction(() => {
  if (!db.prepare('PRAGMA table_info(topics)').all().some((column) => column.name === 'description')) {
    db.exec("ALTER TABLE topics ADD COLUMN description TEXT NOT NULL DEFAULT ''");
  }
  const level = db.prepare("SELECT id, config_json FROM levels WHERE type='keywords'").get();
  if (!level) return;
  const config = JSON.parse(level.config_json);
  if (config.technicalOffersInstalled) return;

  const previousOffers = [
      ['NovaTech', 'Application de gestion des stages', 'Concevez une application de suivi des stages. Vous assurerez la gestion de projet, la communication avec les écoles et le travail en équipe.'],
      ['GreenData', 'Analyse de consommation énergétique', 'Menez une analyse de données sur la consommation énergétique. Vous utiliserez Excel pour le reporting mensuel.'],
      ['MediCare', 'Portail de rendez-vous patients', 'Concevez un portail de rendez-vous patients. La mission combine service client, CRM et communication avec le personnel médical.'],
      ['Atlas', 'Tableau de bord logistique', 'Créez un tableau de bord logistique. Le reporting sous Excel et la gestion du temps sont essentiels pour suivre les livraisons.'],
      ['PixelLab', 'Campagne digitale responsable', 'Déployez une campagne digitale responsable. Vous utiliserez Canva pour les visuels, le SEO pour leur diffusion et l’anglais pour les contenus internationaux.']
  ];
  const removeUnused = db.prepare("DELETE FROM topics WHERE company=? AND pfe_subject=? AND (description='' OR description=?) AND taken_by_group_id IS NULL");
  const fillReserved = db.prepare("UPDATE topics SET description=? WHERE company=? AND pfe_subject=? AND description=''");
  for (const [company, title, description] of previousOffers) {
    removeUnused.run(company, title, description);
    fillReserved.run(description, company, title);
  }

  const addOffer = db.prepare('INSERT INTO topics(company,pfe_subject,description) VALUES (?,?,?)');
  for (const offer of technicalOffers) addOffer.run(offer.company, offer.title, formatOffer(offer));

  const existingSkills = new Set(db.prepare('SELECT keyword FROM keyword_bank WHERE level_id=?').all(level.id).map(({ keyword }) => keyword.toLowerCase()));
  const addSkill = db.prepare('INSERT INTO keyword_bank(level_id,keyword,points) VALUES (?,?,2)');
  for (const skill of new Set(technicalOffers.flatMap((offer) => offer.skills))) {
    if (!existingSkills.has(skill.toLowerCase())) addSkill.run(level.id, skill);
  }
  db.prepare('UPDATE levels SET config_json=? WHERE id=?').run(JSON.stringify({ ...config, technicalOffersInstalled: true }), level.id);
})();

db.transaction(() => {
  const refresh = db.prepare('UPDATE topics SET description=? WHERE company=? AND pfe_subject=? AND description=?');
  for (const offer of technicalOffers) {
    refresh.run(formatOffer(offer), offer.company, offer.title, formatOffer({ ...offer, skills: offer.skills.slice(0, 5) }));
  }
})();
