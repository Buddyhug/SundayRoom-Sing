const checkpoint = {
  current: '1.7.0',
  completed: '1.6.0',
  next: '1.7.1 LAN acceptance',
  remaining: ['2', '3', '4', '5', '6', '7', '8.0.0']
};

console.log('');
console.log('=== SundayRoom Roadmap Checkpoint ===');
console.log(`Current: ${checkpoint.current}`);
console.log(`Completed gate: ${checkpoint.completed}`);
console.log(`Next acceptance: ${checkpoint.next}`);
console.log(`Remaining milestones: ${checkpoint.remaining.join(', ')}`);
console.log('=====================================');
console.log('');
