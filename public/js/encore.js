(function () {
  'use strict';
  const key = 'sundayroom.encore.settings';
  const defaults = { enabled: false, difficulty: 'Normal', tapMode: false };
  function load() {
    try { return { ...defaults, ...JSON.parse(localStorage.getItem(key) || '{}') }; } catch { return { ...defaults }; }
  }
  function save(settings) { localStorage.setItem(key, JSON.stringify(settings)); return settings; }
  window.SundayRoomEncore = { load, save, defaults };
}());
