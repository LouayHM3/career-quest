import { technicalOffers } from './offers.js';
import { normalize } from './scoring.js';

const profiles = [
  ['NA', '#5753aa', 'Amira Ben Salem', 'Responsable IA', 'Inès Mahjoub', 'classic', 'Master en intelligence artificielle', 'Assistant documentaire RAG', 0],
  ['CC', '#237a68', 'Yassine Haddad', 'Responsable SOC', 'Aymen Gharbi', 'split', 'Master en cybersécurité', 'Tableau de bord de supervision SOC', 1],
  ['MS', '#9c6230', 'Rim Trabelsi', 'Responsable IoT', 'Malek Mansour', 'mixed', 'Diplôme d’ingénieur en systèmes embarqués', 'Passerelle de télémétrie ESP32', 2],
  ['GD', '#306541', 'Nour Saïdi', 'Responsable Data', 'Nesrine Kefi', 'oxford', 'Master en ingénierie des données', 'Pipeline ETL pour le reporting', 3],
  ['AC', '#31588a', 'Mehdi Chargui', 'Responsable Cloud', 'Karim Ayadi', 'split', 'Diplôme d’ingénieur en informatique', 'Environnement cloud de test', 4],
  ['SF', '#7c497d', 'Mariem Sassi', 'Responsable DevSecOps', 'Sarra Hmida', 'mixed', 'Master en sécurité des systèmes', 'Contrôles de dépendances en CI/CD', 5],
  ['PP', '#803b57', 'Fares Jaziri', 'Responsable Plateforme', 'Aziz Naceur', 'classic', 'Diplôme d’ingénieur logiciel', 'Déploiement reproductible sur Kubernetes', 6]
];

export function findOfferKit(topic) {
  const index = technicalOffers.findIndex((offer) => offer.company === topic?.company && offer.title === topic?.pfe_subject);
  if (index === -1) return null;
  const offer = technicalOffers[index];
  const [logo, color, recruiter, role, candidate, layout, degree, project, variant] = profiles[index];
  return { offer, brand: { logo, color, recruiter, role, variant }, cv: makeCv(offer.title, offer.skills, { candidate, layout, degree, project, variant }) };
}

function challenge(id, section, text, label, repair, distractor, correctPosition) {
  const options = [distractor, 'Laisser ce bloc tel quel', distractor === 'Supprimer cette information' ? 'Transformer le bloc en image' : 'Supprimer cette information'];
  options.splice(correctPosition, 0, repair);
  return { id, section, text, label, repair, options };
}

function makeCv(title, skills, { candidate, layout, degree, project, variant }) {
  const target = title.replace(/^Stage PFE\s*·\s*/, '');
  const skillLine = skills.slice(0, 3).join(', ');
  const make = (id, section, text, label, repair, distractor) => challenge(id, section, text, label, repair, distractor, (variant + Number(id)) % 4);
  const identity = make('1', 'En-tête', 'Stage recherché · Disponible immédiatement', 'Intitulé trop vague',
    `Candidature au stage PFE · ${target}`, 'Remplacer le titre par « Étudiant motivé »');
  const projectBlock = make('2', 'Mes aventures', project, 'Intitulé de section non standard',
    'Renommer la section « Projets »', 'Renommer la section « Ce que je préfère »');
  const dates = make('3', 'Expérience', `2025–2024 · Projet universitaire · ${project}`, 'Dates dans le mauvais ordre',
    `2024–2025 · Projet universitaire · ${project}`, 'Masquer les dates dans un pied de page');
  const skillsBlock = make('4', variant % 2 ? 'Outils' : 'Section absente', variant % 2 ? skillLine : 'Outils cités dans le projet uniquement', 'Section Compétences absente ou difficile à identifier',
    `Créer la section « Compétences » et lister ${skillLine}`, 'Remplacer les compétences par des pictogrammes');
  const format = make('5', 'Mise en page',
    { classic: 'Coordonnées placées dans une image', split: 'Deux colonnes mêlent compétences, dates et expériences', mixed: 'Quatre polices différentes et titres dessinés', oxford: 'Formation reléguée après les loisirs, sans titre' }[layout],
    'Mise en page qui complique l’extraction ATS',
    { classic: 'Écrire les coordonnées en texte sélectionnable', split: 'Revenir à une colonne et conserver un ordre de lecture linéaire', mixed: 'Utiliser une police lisible et des titres en texte', oxford: 'Ajouter une section « Formation » avant les loisirs' }[layout],
    'Ajouter un cadre décoratif autour de la page');
  const clean = { id: '6', section: 'Formation', text: `2023–2026 · ${degree}`, options: [] };
  const hobbies = layout === 'oxford' ? [{ id: '7', section: 'Loisirs', text: 'Course à pied et photographie', options: [] }] : [];
  if (layout === 'oxford') clean.section = 'Section absente';
  return { candidate, layout, blocks: [identity, ...(variant % 2 ? [skillsBlock, projectBlock, dates] : [projectBlock, dates, skillsBlock]), ...hobbies, clean, format] };
}

export function offerCv(topic) {
  if (!topic) return null;
  const configured = skillsFromDescription(topic.description);
  return findOfferKit(topic)?.cv || makeCv(topic.pfe_subject, configured.length ? configured : ['documentation technique', 'travail en équipe', 'gestion de projet'],
    { candidate: 'Nour Ben Ali', layout: 'classic', degree: 'Diplôme d’ingénieur', project: topic.pfe_subject, variant: 0 });
}

export function skillsFromDescription(description = '') {
  const lines = description.split(/\r?\n/);
  const index = lines.findIndex((line) => /^\s*(?:🛠\uFE0F?\s*)?compétences(?: recherchées)?\s*(?::.*)?$/iu.test(line));
  if (index === -1) return [];
  const separator = lines[index].indexOf(':');
  const inline = separator === -1 ? '' : lines[index].slice(separator + 1).trim();
  const skills = (inline || lines.slice(index + 1).find((line) => line.trim()) || '')
    .split(/\s*[·;,]\s*/).map((value) => value.trim()).filter((value) => value && value.length <= 100);
  return [...new Map(skills.map((skill) => [normalize(skill), skill])).values()].slice(0, 10);
}

export function standBrand(topic) {
  return { ...topic, brand: findOfferKit(topic)?.brand || {
    logo: topic.company.slice(0, 2).toUpperCase(), color: '#4b6e91', recruiter: 'Équipe recrutement', role: 'Responsable du stand', variant: topic.id % 7
  } };
}

export function publicCv(cv) {
  return cv && { candidate: cv.candidate, layout: cv.layout, blocks: cv.blocks.map(({ id, section, text, options }) => ({ id, section, text, options })) };
}

export function submittedCv(cv, fallbackBlocks, payload) {
  const valid = new Set(payload.result?.correct || []);
  const changes = new Map((payload.answers || []).filter(({ block_ref }) => valid.has(block_ref))
    .map(({ block_ref, correction }) => [block_ref, correction]));
  if (!cv) return { candidate: null, layout: 'classic', blocks: fallbackBlocks.map(({ id, text }) => ({ id, text: changes.get(id) || text })) };

  const formatFixed = changes.has('5');
  const layout = formatFixed && ['split', 'mixed'].includes(cv.layout) ? 'classic' : cv.layout;
  let blocks = cv.blocks.flatMap(({ id, section, text }) => {
    if (id === '1' || id === '3') return { id, section, text: changes.get(id) || text };
    if (id === '2' && changes.has(id)) return { id, section: 'Projets', text };
    if (id === '4' && changes.has(id)) return { id, section: 'Compétences', text: changes.get(id).replace(/^Créer la section « Compétences » et lister /u, '') };
    if (id === '5' && formatFixed) return cv.layout === 'classic' ? [{ id, section: 'Coordonnées', text: `${normalize(cv.candidate).replace(/[^a-z0-9]+/g, '.')}@example.com` }] : [];
    if (id === '6' && formatFixed && cv.layout === 'oxford') return { id, section: 'Formation', text };
    return { id, section: section === 'Section absente' ? null : section, text };
  });
  if (formatFixed && cv.layout === 'oxford') {
    const formation = blocks.find(({ id }) => id === '6');
    blocks = [...blocks.filter(({ id }) => id !== '6' && id !== '7'), formation, ...blocks.filter(({ id }) => id === '7')];
  }
  return { candidate: cv.candidate, layout, blocks };
}

export function cvErrorsForOffer(cv) {
  return cv.blocks.filter(({ repair }) => repair).map(({ id, label, repair }) => ({
    block_ref: id, label, points: 2, accepted_corrections_json: JSON.stringify([repair])
  }));
}

export const atsQuestions = [
  ['Un CV avec du texte sélectionnable est généralement plus facile à lire pour un ATS qu’une image du même CV.', true],
  ['Une photo contenant mes coordonnées remplace toujours une ligne de contact en texte.', false],
  ['Quel que soit l’ATS, deux colonnes sont toujours lues dans le bon ordre.', false],
  ['Des titres comme « Expérience » et « Formation » peuvent aider un ATS à repérer les sections.', true],
  ['Reprendre une compétence réellement maîtrisée avec le vocabulaire de l’offre peut aider au rapprochement.', true],
  ['Répéter un mot-clé en texte blanc est une bonne pratique de rédaction de CV.', false],
  ['Des dates cohérentes et présentées de façon uniforme facilitent la compréhension du parcours.', true],
  ['Une URL de portfolio peut être écrite en toutes lettres afin de rester identifiable après extraction.', true],
  ['Un PDF est toujours lisible par un ATS, même s’il ne contient qu’un scan.', false],
  ['On peut garantir le passage de tous les ATS avec un seul modèle de CV.', false]
];
