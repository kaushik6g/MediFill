const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function load(file, mocks) {
  const source = fs.readFileSync(require.resolve(file), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const api = {};
  new Function('exports', 'require', js)(api, name => mocks[name]);
  return api;
}

test('session survives restart, refresh and a failed write, and clears on logout', async () => {
  const data = new Map();
  let fail = false;
  function restart() {
    return load('../config/sessionStorage.ts', {
      'expo-secure-store': {
        getItemAsync: async key => data.get(key) ?? null,
        setItemAsync: async (key, value) => {
          assert.ok(Buffer.byteLength(value) <= 2048);
          if (fail && key.endsWith('.1')) throw new Error('interrupted');
          data.set(key, value);
        },
        deleteItemAsync: async key => data.delete(key),
      },
    }).sessionStorage;
  }
  const value = JSON.stringify({ name: '🌱'.repeat(1300) });
  await restart().setItem('login', value);
  assert.equal(await restart().getItem('login'), value);
  fail = true;
  await assert.rejects(restart().setItem('login', 'x'.repeat(700)));
  assert.equal(await restart().getItem('login'), value);
  fail = false;
  await restart().setItem('login', 'new-session');
  assert.equal(await restart().getItem('login'), 'new-session');
  await restart().removeItem('login');
  assert.equal(await restart().getItem('login'), null);
});

const reminders = load('../services/notificationService.ts', {
  'react-native': { Platform: { OS: 'web' } },
  './notificationPrefs': {},
});

test('five-minute follow-ups continue past an hour and stop before the next dose or midnight', () => {
  const day = new Date(2026, 11, 13);
  const times = reminders.followUpTimesFor(day, '07:30', ['09:00', '07:30']);
  assert.equal(times.length, 17);
  assert.equal(times[0].getMinutes(), 35);
  assert.equal(times.at(-1).getHours(), 8);
  assert.equal(times.at(-1).getMinutes(), 55);
  assert.equal(reminders.followUpTimesFor(day, '23:55', ['23:55']).length, 0);
  assert.equal(reminders.followUpTimesFor(day, '23:54', ['23:54']).length, 1);
});

test('Android receives sorted slots, dose status and quiet times, excluding inactive medicines', () => {
  const med = { id: 'a', name: 'Test', dosage: 'Test', frequency: 'Every other day',
    timeToTake: ['19:35', '08:00', '19:35'], currentQuantity: 4, expiryDate: '2099-01-01' };
  const taken = { 'a|08:00': '08:17' };
  const plan = reminders.alarmPlan([med, { ...med, currentQuantity: 0 }, { ...med, expiryDate: '2000-01-01' }],
    taken, { dndEnabled: true, dndStart: '22:00', dndEnd: '07:00' });
  assert.deepEqual(plan.slots.map(s => [s.start, s.end, s.days]), [[480, 1175, 2], [1175, 1440, 2]]);
  assert.deepEqual(plan.taken, taken);
  assert.deepEqual([plan.quietStart, plan.quietEnd], [1320, 420]);
});
