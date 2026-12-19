(function () {
  'use strict';

  function buildGuestLink(code, { lanIp, guestOrigin } = {}, singMode = false) {
    const url = new URL(singMode ? '/sing.html' : '/guest.html', guestOrigin || window.location.origin);
    if (!guestOrigin && lanIp && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
      url.hostname = lanIp;
    }
    if (singMode) url.searchParams.set('mode', 'guest');
    url.searchParams.set('room', code);
    return url.href;
  }

  window.SundayRoomGuestLink = buildGuestLink;
})();
