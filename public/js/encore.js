(function () {
  'use strict';
  const key = 'sundayroom.encore.settings';
  const defaults = { enabled: false, difficulty: 'Normal', tapMode: false };
  function load() {
    try { return { ...defaults, ...JSON.parse(localStorage.getItem(key) || '{}') }; } catch { return { ...defaults }; }
  }
  function save(settings) { localStorage.setItem(key, JSON.stringify(settings)); return settings; }
  const centsBetween = (actualHz, targetHz) => actualHz > 0 && targetHz > 0 ? Math.abs(1200 * Math.log2(actualHz / targetHz)) : null;
  const tolerance = { Easy: 100, Normal: 75, Expert: 50 };
  function sample(session, actualHz, targetHz, gold) {
    const cents = centsBetween(actualHz, targetHz);
    const hit = cents !== null && cents <= (tolerance[session.difficulty] || tolerance.Normal);
    const nextStreak = hit ? session.streak + 1 : 0;
    const multiplier = Math.min(4, 1 + Math.floor(nextStreak / 12));
    const points = hit ? Math.round((50 + Math.max(0, 1 - cents / (tolerance[session.difficulty] || tolerance.Normal)) * 50) * (gold ? 2 : 1) * multiplier) : 0;
    return { ...session, score: session.score + points, streak: nextStreak, maxStreak: Math.max(session.maxStreak, nextStreak), samples: session.samples + 1, hits: session.hits + (hit ? 1 : 0), lastPoints: points, multiplier };
  }
  window.SundayRoomEncore = { load, save, defaults, sample };
}());
