'use strict';

const DIFFICULTIES = Object.freeze({
  Easy: Object.freeze({ toleranceCents: 100, streakStep: 8 }),
  Normal: Object.freeze({ toleranceCents:  seventyFive(), streakStep: 10 }),
  Expert: Object.freeze({ toleranceCents: 50, streakStep: 12 })
});

function seventyFive() {
  return 75;
}

function normalizeDifficulty(value) {
  return Object.prototype.hasOwnProperty.call(DIFFICULTIES, value) ? value : 'Normal';
}

function centsBetween(actualHz, targetHz) {
  if (!(actualHz > 0) || !(targetHz > 0)) return null;
  return Math.abs(1200 * Math.log2(actualHz / targetHz));
}

function scorePitchSample({ actualHz, targetHz, difficulty = 'Normal', gold = false } = {}) {
  const selected = normalizeDifficulty(difficulty);
  const cents = centsBetween(actualHz, targetHz);
  if (cents === null) return { hit: false, points: 0, cents: null, difficulty: selected, gold: Boolean(gold) };
  const tolerance = DIFFICULTIES[selected].toleranceCents;
  const hit = cents <= tolerance;
  if (!hit) return { hit: false, points: 0, cents: Math.round(cents), difficulty: selected, gold: Boolean(gold) };
  const precision = Math.max(0, 1 - cents / tolerance);
  const points = Math.round((50 + precision * 50) * (gold ? 2 : 1));
  return { hit: true, points, cents: Math.round(cents), difficulty: selected, gold: Boolean(gold) };
}

function createEncoreSession({ difficulty = 'Normal', tapMode = false } = {}) {
  return { difficulty: normalizeDifficulty(difficulty), tapMode: Boolean(tapMode), score: 0, streak: 0, maxStreak: 0, hits: 0, samples: 0, goldHits: 0 };
}

function applySample(session, sample) {
  const result = scorePitchSample({ ...sample, difficulty: session.difficulty });
  const next = { ...session, samples: session.samples + 1 };
  if (!result.hit) return { session: { ...next, streak: 0 }, result };
  const streak = next.streak + 1;
  const multiplier = Math.min(4, 1 + Math.floor(streak / DIFFICULTIES[next.difficulty].streakStep));
  const points = result.points * multiplier;
  return {
    session: { ...next, score: next.score + points, streak, maxStreak: Math.max(next.maxStreak, streak), hits: next.hits + 1, goldHits: next.goldHits + (result.gold ? 1 : 0) },
    result: { ...result, multiplier, awarded: points }
  };
}

function summarizeEncore(session) {
  const accuracy = session.samples ? Math.round((session.hits / session.samples) * 100) : 0;
  return { score: session.score, accuracy, streak: session.maxStreak, goldHits: session.goldHits, scoringStatus: session.samples ? 'measured' : 'unscored' };
}

module.exports = { DIFFICULTIES, normalizeDifficulty, centsBetween, scorePitchSample, createEncoreSession, applySample, summarizeEncore };
