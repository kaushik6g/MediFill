const test = require('node:test');
const assert = require('node:assert/strict');
const { selectProfile, profileKey, doseIsDue } = require('../utils/profileSchedule.ts');

test('one active profile survives a reload, owner refresh, and removal', () => {
  const users = [{ id: 'auth', isActive: true }, { id: 'family', isActive: false }];
  const switched = selectProfile(users, 'family');
  const restored = JSON.parse(JSON.stringify(switched));
  const refreshed = selectProfile([users[0], restored[1]], restored.find(u => u.isActive).id);
  assert.deepEqual(refreshed.map(u => u.isActive), [false, true]);
  assert.deepEqual(selectProfile(refreshed, 'auth'), users);
  assert.equal(selectProfile([switched[0]], 'family')[0].isActive, true);
});

test('profile storage is isolated by account and profile', () => {
  const keys = ['a', 'b'].flatMap(uid => ['auth', 'family', 'profiles'].map(id => profileKey(uid, id)));
  assert.equal(new Set(keys).size, 6);
  assert.ok(!keys.includes('auth'));
});

test('dose unlocks at its local minute, including midnight', () => {
  const day = new Date(2026, 11, 13, 17, 30);
  const now = new Date(2026, 11, 13, 8, 29, 59, 999);
  assert.equal(doseIsDue(day, '08:30', now), false);
  assert.equal(doseIsDue(day, '08:30', new Date(+now + 1)), true);
  assert.equal(doseIsDue(day, '8:29', now), true);
  assert.equal(doseIsDue(new Date(2026, 11, 14), '00:00', now), false);
  assert.equal(doseIsDue(new Date(2026, 11, 12), '23:59', now), false);
  assert.equal(doseIsDue(day, '24:00', now), false);
  assert.equal(doseIsDue(day, '00:00', new Date(2026, 11, 13)), true);
});
