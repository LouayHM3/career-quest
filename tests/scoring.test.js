import test from 'node:test';
import assert from 'node:assert/strict';
import { focusPenalty, keywordsForOffer, normalize, scoreCorrections, scoreKeywords, scoreSummary } from '../server/scoring.js';

test('le score ATS varie avec l’offre et ne compte une compétence qu’une fois', () => {
  const bank = [
    { keyword: 'Analyse de données', aliases: ['data analysis'], points: 5 },
    { keyword: 'Excel', points: 2 },
    { keyword: 'SEO', points: 4 }
  ];
  const draft = 'Excel\nSEO\ndata analysis\nAnalyse de données';
  assert.equal(scoreKeywords(draft, keywordsForOffer(bank, 'Data analysis et Excel.')).score, 7);
  assert.equal(scoreKeywords(draft, keywordsForOffer(bank, 'Expérience SEO et excellente communication.')).score, 4);
});

test('normalise accents, casse et espaces', () => {
  assert.equal(normalize('  ÉQUIPE   '), 'equipe');
});

test('score ATS : aliases, doublons, leurres et plafond de 30 entrées', () => {
  const bank = [
    { keyword: 'Gestion de projet', aliases: ['pilotage'], points: 4, is_decoy: false },
    { keyword: 'Analyse de données', aliases: ['data analysis'], points: 5, is_decoy: false },
    { keyword: 'Astronomie', aliases: [], points: 2, is_decoy: true }
  ];
  const score = scoreKeywords('PILOTAGE\nanalyse de données\nAnalyse de données\nastronomie\nhors sujet', bank);
  assert.equal(score.score, 8);
  assert.deepEqual(score.found, ['Gestion de projet', 'Analyse de données', 'Astronomie']);
  assert.equal(score.submitted, 4);
  assert.equal(scoreKeywords(Array.from({ length: 35 }, (_, i) => `mot${i}`).join('\n'), bank).submitted, 30);
});

test('corrections acceptées : score sans double comptage et jauge ATS', () => {
  const errors = [
    { block_ref: '1', points: 3, accepted_corrections_json: '["Compétences détaillées"]' },
    { block_ref: '2', points: 1, accepted_corrections_json: '["2024"]' }
  ];
  const result = scoreCorrections([
    { block_ref: '1', correction: '  COMPÉTENCES DÉTAILLÉES ' },
    { block_ref: '1', correction: 'Compétences détaillées' }
  ], errors);
  assert.equal(result.score, 3);
  assert.equal(result.quality, 75);
  assert.deepEqual(result.correct, ['1']);
});

test('pénalités focus : grâce, première sortie gratuite, cumul plafonné et pause', () => {
  assert.equal(focusPenalty({ durationSec: 5, exitIndex: 2 }), 0);
  assert.equal(focusPenalty({ durationSec: 35, exitIndex: 1, firstFree: true }), 0);
  assert.equal(focusPenalty({ durationSec: 35, exitIndex: 2, firstFree: true }), 5);
  assert.equal(focusPenalty({ durationSec: 200, exitIndex: 3, cap: 4 }), 4);
  assert.equal(focusPenalty({ durationSec: 200, exitIndex: 3, paused: true }), 0);
});

test('score final : bonus, coût de joker et pénalités', () => {
  assert.deepEqual(scoreSummary(9, 3 - 2, 4), { total_score: 10, penalty_total: 4, final: 6 });
});
