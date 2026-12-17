const baseUrl = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
const expectedRoom = process.argv[3] || '';

async function fetchWithTimeout(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    return await fetch(url, { signal: controller.signal });
  } catch (error) {
    throw new Error(`Request failed for ${url}: ${error.name === 'AbortError' ? 'timed out after 8 seconds' : error.message}`);
  } finally {
    clearTimeout(timeout);
  }
}

const response = await fetchWithTimeout(`${baseUrl}/api/health`);
if (!response.ok) throw new Error(`Health request failed with HTTP ${response.status}`);
const health = await response.json();
if (health.status !== 'ok') throw new Error(`Server status is ${health.status || 'unknown'}`);

for (const page of ['/sing.html', '/guest.html']) {
  const pageResponse = await fetchWithTimeout(`${baseUrl}${page}`);
  if (!pageResponse.ok) throw new Error(`${page} failed with HTTP ${pageResponse.status}`);
}
const capabilitiesResponse = await fetchWithTimeout(`${baseUrl}/api/capabilities`);
if (!capabilitiesResponse.ok) throw new Error(`/api/capabilities failed with HTTP ${capabilitiesResponse.status}`);
const capabilities = await capabilitiesResponse.json();
if ((capabilities.status !== undefined && capabilities.status !== 'ok') || !capabilities.capabilities) {
  throw new Error('Capabilities contract is missing or unhealthy');
}
for (const capability of ['roomSessions', 'cdgPlayback']) {
  if (capabilities.capabilities?.[capability] !== true) {
    throw new Error(`Required capability ${capability} is unavailable`);
  }
}

const rooms = Array.isArray(health.roomCodes) ? health.roomCodes : [];
if (expectedRoom && !rooms.some((room) => String(room).toUpperCase() === expectedRoom.toUpperCase())) {
  throw new Error(`Room ${expectedRoom} is not active`);
}

console.log(`SundayRoom ${health.version || 'unknown'} healthy · ${rooms.length} active room(s)`);
console.log('Host Stage and Guest Remote pages reachable');
console.log('Capabilities contract reachable · room sessions and CD+G playback enabled');
if (expectedRoom) console.log(`Room ${expectedRoom} is active`);
