const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('fs');
const test = require('node:test');

// Execute the real sync module with an in-memory Supabase client.
function setup() {
  const requests = [];
  let notify;
  let saved;
  const client = {
    from() { return this; }, select() { return this; },
    eq(field, uid) {
      assert.equal(field, 'user_id');
      return { order: () => new Promise(resolve => requests.push({ uid, resolve })) };
    },
    upsert(row) { saved = row; return {}; },
    channel() { return this; },
    on(event, options, callback) { notify = callback; return this; },
    subscribe() { return this; }, removeChannel() {},
  };
  const source = fs.readFileSync(require.resolve('../services/firestoreSync.ts'), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const api = {};
  new Function('exports', 'require', js)(api, () => ({ supabase: client }));
  return { api, requests, notify: () => notify(), saved: () => saved };
}

test('late account responses are ignored and empty snapshots clear stale medicines', async () => {
  const { api, requests, notify } = setup();
  const updates = [];
  const connect = uid => api.subscribeMedicines(uid, rows => updates.push(rows), assert.fail, () => 0);
  const leave = connect('a');
  leave();
  connect('b');
  assert.deepEqual(requests.map(r => r.uid), ['a', 'b']);
  requests[0].resolve({ data: [{ user_id: 'a', id: 'old' }] });
  requests[1].resolve({ data: [{ user_id: 'a', id: 'old' }, { user_id: 'b', id: 'new', current_quantity: 2 }] });
  await Promise.resolve();
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0].map(m => m.id), ['new']);
  assert.equal(updates[0][0].currentQuantity, 2);
  const done = notify();
  requests[2].resolve({ data: [] });
  await done;
  assert.deepEqual(updates[1], []);
});

test('local writes use the account ID and database column names', async () => {
  const { api, saved } = setup();
  await api.saveMedicineToCloud('b', { id: '1', user_id: 'a', timeToTake: ['09:15'], currentQuantity: 5 });
  assert.equal(saved().user_id, 'b');
  assert.deepEqual(saved().time_to_take, ['09:15']);
  assert.equal(saved().current_quantity, 5);
  assert.equal(saved().currentQuantity, undefined);
});
