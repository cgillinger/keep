// Live co-editing, server side: per-note version counter, 409 bodies that carry
// the current note, and presence over the websocket.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { startServer, Client, expectStatus, uniqueName, repoRoot } = require('./helpers');

let srv;
before(async () => { srv = await startServer(); });
after(async () => { await srv.stop(); });

const sleep = (ms) => new Promise(res => setTimeout(res, ms));
async function waitFor(pred, timeoutMs = 3000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (pred()) return true;
    await sleep(20);
  }
  return !!pred();
}
const WebSocket = require(path.join(repoRoot, 'node_modules', 'ws'));
const open = (c) => new Promise((resolve, reject) => {
  const ws = new WebSocket(srv.base, { headers: { cookie: c.cookieHeader(), origin: srv.base } });
  ws.msgs = [];
  ws.closed = false;
  ws.on('message', m => ws.msgs.push(JSON.parse(m)));
  ws.on('close', () => { ws.closed = true; });
  ws.on('open', () => resolve(ws));
  ws.on('error', reject);
});
const presenceMsgs = (ws) => ws.msgs.filter(m => m.type === 'note_presence');
const lastPresence = (ws) => presenceMsgs(ws).slice(-1)[0];
const ids = (m) => m.users.map(u => u.id);

async function newUser(prefix) {
  const c = new Client(srv.base);
  const user = await c.register(uniqueName(prefix), 'hemligt1');
  return { c, user };
}
async function createNote(c, extra = {}) {
  const r = await c.req('/api/notes', {
    method: 'POST',
    json: { title: 't0', content: 'c0', is_checklist: true, checklist_items: [{ text: 'a', checked: false }], ...extra }
  });
  await expectStatus(r, 200, 'create');
  return r.json();
}
const put = (c, id, json) => c.req(`/api/notes/${id}`, {
  method: 'PUT',
  json: { title: 't', content: 'c', is_checklist: true, checklist_items: [{ text: 'a', checked: false }], ...json }
});
async function share(owner, noteId, userId, permission) {
  await expectStatus(await owner.req(`/api/notes/${noteId}/share`, { method: 'POST', json: { userId, permission } }), 200, 'share');
}
async function listOf(c, qs = '') {
  const r = await c.req('/api/notes' + qs);
  await expectStatus(r, 200, 'list');
  return (await r.json()).notes;
}

test('version starts at 1, bumps by exactly 1 per PUT, and shows in every list', async () => {
  const { c: owner } = await newUser('vo');
  const { c: rec, user: recUser } = await newUser('vr');
  const note = await createNote(owner);
  assert.equal(note.version, 1);
  assert.equal((await listOf(owner)).find(n => n.id === note.id).version, 1);

  for (let i = 2; i <= 4; i++) {
    const r = await put(owner, note.id, { title: 'v' + i });
    await expectStatus(r, 200, 'put');
    assert.equal((await r.json()).version, i);
  }

  await share(owner, note.id, recUser.id, 'view');
  assert.equal((await listOf(rec)).find(n => n.id === note.id).version, 4, 'default list (shared part)');
  assert.equal((await listOf(rec, '?shared=true')).find(n => n.id === note.id).version, 4, '?shared=true');
  assert.equal((await listOf(owner)).find(n => n.id === note.id).version, 4, 'default list (own part)');

  await expectStatus(await put(owner, note.id, { title: 'v5', is_archived: true }), 200, 'archive');
  const arch = (await listOf(owner, '?archived=true')).find(n => n.id === note.id);
  assert.equal(arch.version, 5, '?archived=true');
});

test('expected_version: correct passes, stale gets 409 with the current note and changes nothing', async () => {
  const { c: owner } = await newUser('evo');
  const note = await createNote(owner);
  await expectStatus(await put(owner, note.id, { title: 'one', expected_version: 1 }), 200, 'fresh');
  const r = await put(owner, note.id, {
    title: 'stale', content: 'stale', expected_version: 1
  });
  assert.equal(r.status, 409);
  const body = await r.json();
  assert.equal(body.conflict, true);
  assert.equal(body.version, 2);
  assert.ok(body.updated_at);
  assert.equal(body.note.id, note.id);
  assert.equal(body.note.title, 'one');
  assert.equal(body.note.content, 'c');
  assert.equal(body.note.version, 2);
  assert.ok(Array.isArray(body.note.checklist_items));
  assert.equal(body.note.checklist_items[0].text, 'a');
  assert.equal('permission' in body.note, false);

  const now = (await listOf(owner)).find(n => n.id === note.id);
  assert.equal(now.title, 'one');
  assert.equal(now.version, 2);
});

test('two same-second saves with the same expected_version: one 200, one 409', async () => {
  const { c: owner } = await newUser('sso');
  const note = await createNote(owner);
  const [a, b] = await Promise.all([
    put(owner, note.id, { title: 'A', expected_version: 1 }),
    put(owner, note.id, { title: 'B', expected_version: 1 })
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  const loser = a.status === 409 ? a : b;
  const body = await loser.json();
  assert.equal(body.version, 2);
  assert.ok(['A', 'B'].includes(body.note.title));
});

test('expected_updated_at-only clients still work; their 409 also carries note and version', async () => {
  const { c: owner } = await newUser('euo');
  const note = await createNote(owner);
  await expectStatus(await put(owner, note.id, { title: 'ok', expected_updated_at: note.updated_at }), 200, 'matching');
  const r = await put(owner, note.id, { title: 'x', expected_updated_at: '2000-01-01 00:00:00' });
  assert.equal(r.status, 409);
  const body = await r.json();
  assert.equal(body.conflict, true);
  assert.ok(body.updated_at);
  assert.equal(body.version, 2);
  assert.equal(body.note.title, 'ok');
  assert.ok(Array.isArray(body.note.checklist_items));
});

test('edit-permission recipient can save with expected_version and gets note on 409', async () => {
  const { c: owner } = await newUser('eo');
  const { c: rec, user: recUser } = await newUser('er');
  const note = await createNote(owner);
  await share(owner, note.id, recUser.id, 'edit');
  const ok = await put(rec, note.id, { title: 'by rec', expected_version: 1 });
  await expectStatus(ok, 200, 'rec save');
  assert.equal((await ok.json()).version, 2);
  const r = await put(rec, note.id, { title: 'again', expected_version: 1 });
  assert.equal(r.status, 409);
  const body = await r.json();
  assert.equal(body.note.title, 'by rec');
  assert.equal(body.version, 2);
  assert.equal('permission' in body.note, false);
});

test('presence: lists, leave, disconnect, and one entry per user', async () => {
  const { c: owner, user: ownerUser } = await newUser('po');
  const { c: rec, user: recUser } = await newUser('pr');
  const note = await createNote(owner);
  await share(owner, note.id, recUser.id, 'edit');

  const wo = await open(owner);
  const wr = await open(rec);
  wo.send(JSON.stringify({ type: 'presence', noteId: note.id }));
  wr.send(JSON.stringify({ type: 'presence', noteId: note.id }));

  assert.ok(await waitFor(() => lastPresence(wo) && ids(lastPresence(wo)).length === 2), 'owner sees both');
  assert.ok(await waitFor(() => lastPresence(wr) && ids(lastPresence(wr)).length === 2), 'recipient sees both');
  const m = lastPresence(wo);
  assert.equal(m.noteId, note.id);
  assert.deepEqual(ids(m), [ownerUser.id, recUser.id].sort((x, y) => x - y));
  const entry = m.users.find(u => u.id === recUser.id);
  assert.equal(entry.username, recUser.username);
  assert.ok('avatar_color' in entry);

  // A second tab for the owner does not duplicate them.
  const wo2 = await open(owner);
  wo2.send(JSON.stringify({ type: 'presence', noteId: note.id }));
  assert.ok(await waitFor(() => presenceMsgs(wr).length >= 3), 'second tab broadcast');
  assert.equal(ids(lastPresence(wr)).length, 2);
  wo2.close();
  await waitFor(() => wo2.closed);
  await sleep(100);
  assert.equal(ids(lastPresence(wr)).length, 2, 'still both after owner closes one tab');

  // Recipient leaves.
  wr.send(JSON.stringify({ type: 'presence', noteId: null }));
  assert.ok(await waitFor(() => ids(lastPresence(wo)).length === 1 && ids(lastPresence(wo))[0] === ownerUser.id));
  assert.ok(await waitFor(() => ids(lastPresence(wr)).length === 1), 'recipient also gets the list');

  // Owner disconnects: recipient (no longer present) gets an empty list.
  wo.close();
  assert.ok(await waitFor(() => { const l = lastPresence(wr); return l && l.users.length === 0; }), 'empty list');
  wr.close();
});

test('presence: no access means no broadcast; garbage frames are ignored', async () => {
  const { c: owner, user: ownerUser } = await newUser('ao');
  const { c: out } = await newUser('ax');
  const note = await createNote(owner);
  const wo = await open(owner);
  const wx = await open(out);

  wx.send(JSON.stringify({ type: 'presence', noteId: note.id }));
  wx.send('not json');
  wx.send(JSON.stringify({ type: 'other', noteId: note.id }));
  wx.send(JSON.stringify({ type: 'presence', noteId: String(note.id) }));
  wx.send(JSON.stringify({ type: 'presence', noteId: -1 }));
  wx.send(JSON.stringify({ type: 'presence', noteId: 1.5 }));
  wx.send(JSON.stringify({ type: 'presence' }));
  wx.send('null');
  await sleep(300);
  assert.equal(wx.closed, false, 'socket stays open');
  assert.equal(presenceMsgs(wx).length, 0, 'unrelated user receives nothing');
  assert.equal(presenceMsgs(wo).length, 0, 'no broadcast from rejected frames');

  wo.send(JSON.stringify({ type: 'presence', noteId: note.id }));
  assert.ok(await waitFor(() => presenceMsgs(wo).length === 1));
  assert.deepEqual(ids(lastPresence(wo)), [ownerUser.id]);
  assert.equal(presenceMsgs(wx).length, 0);
  wo.close();
  wx.close();
});
