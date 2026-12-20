const checkpoint = {
  current: '3.0.7',
  completed: '3.0.6',
  next: '3.0.8',
  remaining: ['2', '3', '4', '5', '6', '7', '8.0.0']
};

const labelPattern = /^\d+(?:\.\d+)*$/;
for (const label of [checkpoint.current, checkpoint.completed, checkpoint.next, '8.0.0']) {
  if (!labelPattern.test(label)) throw new Error(`Invalid roadmap checkpoint label: ${label}`);
}
if (!checkpoint.remaining.every((label) => labelPattern.test(label))) {
  throw new Error('Invalid remaining roadmap checkpoint label');
}

console.log('');
console.log('=== SundayRoom Roadmap Checkpoint ===');
console.log(`Current: ${checkpoint.current}`);
console.log(`Completed gate: ${checkpoint.completed}`);
console.log(`Next acceptance: ${checkpoint.next} physical LAN and Shield/hardware acceptance`);
console.log(`Remaining milestones: ${checkpoint.remaining.join(', ')}`);
console.log(`Steps remaining: ${checkpoint.remaining.length}`);
console.log('=====================================');
console.log('');
