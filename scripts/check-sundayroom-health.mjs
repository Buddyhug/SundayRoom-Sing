const baseUrl = (process.argv[2] || 'http://localhost:3100').replace(/\/$/, '');
const expectedRoom = process.argv[3] || '';

const response = await fetch(`${baseUrl}/api/health`);
if (!response.ok) throw new Error(`Health request failed with HTTP ${response.status}`);
const health = await response.json();
if (health.status !== 'ok') throw new Error(`Server status is ${health.status || 'unknown'}`);

const rooms = Array.isArray(health.roomCodes) ? health.roomCodes : [];
if (expectedRoom && !rooms.some((room) => String(room).toUpperCase() === expectedRoom.toUpperCase())) {
  throw new Error(`Room ${expectedRoom} is not active`);
}

console.log(`SundayRoom ${health.version || 'unknown'} healthy · ${rooms.length} active room(s)`);
if (expectedRoom) console.log(`Room ${expectedRoom} is active`);
