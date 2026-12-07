export function normalize(value = '') {
  return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
}

export const defaultOffer = 'Vous rejoignez une équipe qui prépare le tableau de bord d’un projet. Vous aiderez à réunir les données, vérifier les chiffres et présenter les résultats.\n\nCompétences recherchées\ngestion de projet · communication · travail en équipe · gestion du temps · Excel · analyse de données · reporting · rédaction · présentation · suivi des indicateurs';

export function keywordsForOffer(bank, description) {
  const tokenize = (value) => normalize(value).replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim();
  const offer = ` ${tokenize(description)} `;
  return bank.filter((entry) => [entry.keyword, ...(entry.aliases || [])].some((word) => {
    const phrase = tokenize(word);
    return phrase && offer.includes(` ${phrase} `);
  }));
}

export function scoreKeywords(input, bank, limit = 30) {
  const words = [...new Set(String(input).split(/\r?\n/).map(normalize).filter(Boolean))].slice(0, limit);
  let score = 0;
  const found = [];
  const missed = [];
  for (const word of words) {
    const match = bank.find((item) => [item.keyword, ...(item.aliases || [])].some((alias) => normalize(alias) === word));
    if (!match || found.includes(match.keyword)) continue;
    found.push(match.keyword);
    if (match.is_decoy) score -= Math.max(1, Math.ceil(match.points / 2));
    else score += match.points;
  }
  for (const item of bank) if (!item.is_decoy && !found.includes(item.keyword)) missed.push(item.keyword);
  return { score: Math.max(0, score), found, missed, submitted: words.length };
}

export function focusPenalty({ durationSec, graceSec = 5, firstFree = false, exitIndex = 1, exitPenalty = 2, perTenSecPenalty = 1, cap = 10, paused = false }) {
  if (paused || durationSec <= graceSec || (firstFree && exitIndex === 1)) return 0;
  return Math.min(cap, exitPenalty + Math.floor(durationSec / 10) * perTenSecPenalty);
}

export function scoreCorrections(answers, errors) {
  let score = 0;
  const correct = [];
  const seen = new Set();
  for (const answer of answers) {
    if (seen.has(answer.block_ref)) continue;
    seen.add(answer.block_ref);
    const error = errors.find((item) => item.block_ref === answer.block_ref);
    if (!error) continue;
    const accepted = JSON.parse(error.accepted_corrections_json || '[]').map(normalize);
    if (accepted.some((value) => value === normalize(answer.correction))) {
      score += error.points;
      correct.push(error.block_ref);
    }
  }
  const possible = errors.reduce((total, item) => total + item.points, 0);
  return { score, correct, quality: possible ? Math.round((score / possible) * 100) : 0 };
}

export function scoreSummary(submissionScore, bonusPoints, penalties) {
  const total = submissionScore + bonusPoints;
  return { total_score: total, penalty_total: penalties, final: total - penalties };
}
