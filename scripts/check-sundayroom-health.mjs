const baseUrl = (process.argv[2] || 'http://localhost:3000').replace(/\/+$/, '');
const expectedRoom = (process.argv[3] || '').trim().toUpperCase();

async function checkEndpoint(path, mediaType) {
  const url = new URL(`${baseUrl}${path}`);
  const response = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: 'manual' }).catch((error) => {
    const reason = error.name === 'TimeoutError' ? 'timed out after 8 seconds' : (error.cause?.code || error.message);
    throw new Error(`${url} could not be reached (${reason})`);
  });
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  const contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (contentType !== mediaType) throw new Error(`${url} should return ${mediaType}, received ${contentType || 'no content type'}`);
  return response;
}

async function checkPage(path, marker) {
  const response = await checkEndpoint(path, 'text/html');
  const body = await response.text();
  if (!body.includes(marker)) {
    throw new Error(`${response.url} did not contain the expected application marker`);
  }
}

async function getJson(path) {
  const response = await checkEndpoint(path, 'application/json');
  return response.json().catch(() => {
    throw new Error(`${response.url} did not return valid JSON`);
  });
}

try {
  const health = await getJson('/api/health');
  if (health?.status !== 'ok' || typeof health.version !== 'string' || !health.version || !Array.isArray(health.roomCodes)) {
    throw new Error('The server does not report a healthy SundayRoom version and room list');
  }

  const contract = await getJson('/api/capabilities');
  if (contract?.version !== health.version || !contract.capabilities) {
    throw new Error('The capabilities contract is missing or reports a different server version');
  }
  for (const capability of ['roomSessions', 'cdgPlayback']) {
    if (contract.capabilities[capability] !== true) {
      throw new Error(`Required capability ${capability} is unavailable`);
    }
  }

  const pages = [
    ['/', 'SundayRoom'],
    ['/sing.html', 'SundayRoom'],
    ['/host.html', 'TV Host Stage'],
    ['/guest.html', 'SundayRoom'],
    ['/music.html', 'Music Server'],
    ['/recap.html', 'Party Recap']
  ];
  for (const [page, marker] of pages) {
    await checkPage(page, marker);
  }

  if (expectedRoom && !health.roomCodes.some((room) => String(room).toUpperCase() === expectedRoom)) {
    throw new Error(`Room ${expectedRoom} is not active`);
  }

  console.log(`SundayRoom ${health.version} healthy at ${baseUrl} · ${health.roomCodes.length} active room(s)`);
  console.log('Launch Hub, Sing Stage, TV Host Stage, Guest Remote, Music Server and Recap pages reachable');
  console.log('Capabilities contract reachable · room sessions and CD+G playback enabled');
  if (expectedRoom) console.log(`Room ${expectedRoom} is active`);
} catch (error) {
  console.error(`SundayRoom health check failed for ${baseUrl}: ${error.message}. Use the URL and port printed by the intended SundayRoom server.`);
  process.exitCode = 1;
}
