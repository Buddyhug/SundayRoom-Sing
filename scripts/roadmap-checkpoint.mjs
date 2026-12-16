const checkpoint = {
  current: '3.0.3',
  completed: '3.0.2',
  next: '3.0.4',
  remaining: ['2', '3', '4', '5', '6', '7', '8.0.0']
};

const labelPattern = /^\d+(?:\.\d+)+$/;
for (const label of [checkpoint.current, checkpoint.completed, checkpoint.next, '8.0.0']) {
  if (!labelPattern.test(label)) throw new Error(`Invalid roadmap checkpoint label: ${label}`);
}

console.log('');
console.log('=== SundayRoom Roadmap Checkpoint ===');
console.log(`Current: ${checkpoint.current}`);
console.log(`Completed gate: ${checkpoint.completed}`);
console.log(`Next acceptance: ${checkpoint.next} LAN acceptance`);
console.log(`Remaining milestones: ${checkpoint.remaining.join(', ')}`);
console.log('=====================================');
console.log('');
