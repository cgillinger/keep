// Three-way merge used by the editor when two people have the same note open.
const { test } = require('node:test');
const assert = require('node:assert');
const { mergeText, mergeChecklist, mergeImages, mergeNote } = require('../public/note-merge.js');

const text = (b, l, r) => mergeText(b, l, r).text;
const items = (...texts) => texts.map(t => (typeof t === 'string' ? { text: t, checked: false } : t));
const texts = (list) => list.map(i => (i.checked ? `[x] ${i.text}` : i.text));

test('text: only one side changed', () => {
  assert.equal(text('a\nb', 'a\nb', 'a\nb\nc'), 'a\nb\nc');
  assert.equal(text('a\nb', 'a\nb\nc', 'a\nb'), 'a\nb\nc');
  assert.equal(text('a\nb\nc', 'a\nb\nc', 'a\nc'), 'a\nc');
});

test('text: changes in different places are combined', () => {
  assert.equal(text('a\nb\nc', 'a1\nb\nc', 'a\nb\nc1'), 'a1\nb\nc1');
  assert.equal(text('a\nb\nc', 'x\na\nb\nc', 'a\nb\nc\ny'), 'x\na\nb\nc\ny');
  assert.equal(text('a\nb\nc\nd', 'a\nc\nd', 'a\nb\nc\nd2'), 'a\nc\nd2');
  // Adjacent lines are still different places
  assert.equal(text('a\nb', 'a1\nb', 'a\nb1'), 'a1\nb1');
});

test('text: both added at the end (the wish-list case) keeps both', () => {
  assert.equal(text('Bok', 'Bok\nLego', 'Bok\nSkridskor'), 'Bok\nLego\nSkridskor');
  assert.equal(text('', 'Lego', 'Skridskor'), 'Lego\nSkridskor');
});

test('text: both changed the same line keeps both versions, local first', () => {
  assert.equal(text('a\nb\nc', 'a\nb local\nc', 'a\nb remote\nc'), 'a\nb local\nb remote\nc');
});

test('text: identical change on both sides is applied once', () => {
  assert.equal(text('a\nb', 'a\nb\nc', 'a\nb\nc'), 'a\nb\nc');
  assert.equal(text('a\nb', 'a\nX', 'a\nX'), 'a\nX');
  assert.equal(text('a\nb\nc', 'a\nc', 'a\nc'), 'a\nc');
});

test('text: an edit beats a delete of the same line', () => {
  assert.equal(text('a\nb\nc', 'a\nc', 'a\nb2\nc'), 'a\nb2\nc');
  assert.equal(text('a\nb\nc', 'a\nb2\nc', 'a\nc'), 'a\nb2\nc');
});

test('text: typing continues cleanly after a same-line collision was split', () => {
  // A saved "He" first; B (who typed "Wo") merged to "Wo\nHe" and saved that.
  // A has meanwhile typed on: base "He", local "Hello".
  assert.equal(text('He', 'Hello', 'Wo\nHe'), 'Wo\nHello');
  // B keeps typing while A's next save comes in.
  assert.equal(text('Wo\nHe', 'World\nHe', 'Wo\nHello'), 'World\nHello');
});

test('text: overlapping multi-line changes lose nothing', () => {
  const out = text('1\n2\n3\n4\n5', '1\nL2\nL3\nL4\n5', '1\n2\nR3\n4\n5');
  assert.equal(out, '1\nL2\nL3\nL4\nR3\n5');
});

test('text: caret follows its line through the merge', () => {
  const base = 'a\nb\nc', local = 'a\nb\ncd';
  const m = mergeText(base, local, 'new\na\nb\nc');
  assert.equal(m.text, 'new\na\nb\ncd');
  assert.equal(m.mapOffset(local.length), m.text.length);          // end of "cd"
  assert.equal(m.mapOffset(0), 4);                                  // start of "a"
  assert.equal(m.mapOffset(3), 7);                                  // after "b"
  // The caret's line is deleted by the other side: jump to the next survivor
  const d = mergeText('a\nb\nc', 'a\nb\nc', 'a\nc');
  assert.equal(d.mapOffset(2), 2);
  // Remote rewrote the caret's (locally untouched) line: stay on it, clamped
  const e = mergeText('a\nlong line\nc', 'a\nlong line\nc', 'a\nx\nc');
  assert.equal(e.mapOffset(9), 3);
});

test('text: large inputs fall back gracefully and still keep both sides', () => {
  const big = Array.from({ length: 3000 }, (_, i) => `line ${i}`);
  const local = big.map((l, i) => (i % 2 ? l + ' L' : l)).join('\n');
  const remote = big.join('\n') + '\nremote tail';
  const out = text(big.join('\n'), local, remote);
  assert.ok(out.includes('line 1 L'));
  assert.ok(out.endsWith('remote tail'));
});

test('checklist: both add an item at the end', () => {
  const m = mergeChecklist(items('Bok'), items('Bok', 'Lego'), items('Bok', 'Skridskor'));
  assert.deepEqual(texts(m.items), ['Bok', 'Lego', 'Skridskor']);
  assert.deepEqual(m.localIndex, [0, 1, -1]);
});

test('checklist: ticks on different items are combined', () => {
  const base = items('a', 'b', 'c');
  const local = items({ text: 'a', checked: true }, 'b', 'c');
  const remote = items('a', 'b', { text: 'c', checked: true });
  assert.deepEqual(texts(mergeChecklist(base, local, remote).items), ['[x] a', 'b', '[x] c']);
});

test('checklist: one ticks an item while the other edits its text', () => {
  const base = items('a', 'b');
  const ticked = items('a', { text: 'b', checked: true });
  const edited = items('a', 'b (blå)');
  assert.deepEqual(texts(mergeChecklist(base, ticked, edited).items), ['a', '[x] b (blå)']);
  assert.deepEqual(texts(mergeChecklist(base, edited, ticked).items), ['a', '[x] b (blå)']);
  // The edited row is the same editor row locally, so it can be updated in place
  assert.deepEqual(mergeChecklist(base, ticked, edited).localIndex, [0, 1]);
});

test('checklist: unticking wins over the stale ticked state', () => {
  const base = items({ text: 'a', checked: true });
  assert.deepEqual(texts(mergeChecklist(base, items('a'), base).items), ['a']);
  assert.deepEqual(texts(mergeChecklist(base, base, items('a')).items), ['a']);
});

test('checklist: remote delete and local add; both edit the same item', () => {
  const m = mergeChecklist(items('a', 'b', 'c'), items('a', 'b', 'c', 'd'), items('a', 'c'));
  assert.deepEqual(texts(m.items), ['a', 'c', 'd']);
  assert.deepEqual(m.localIndex, [0, 2, 3]);
  const both = mergeChecklist(items('a', 'b'), items('a', 'b1'), items('a', 'b2'));
  assert.deepEqual(texts(both.items), ['a', 'b1', 'b2']);
});

test('checklist: headers and confidence survive and headers stay distinct from items', () => {
  const base = [{ text: 'Mat', checked: false, isHeader: true }, { text: 'Mjölk', checked: false, confidence: 7 }];
  const local = [...base, { text: 'Ost', checked: false }];
  const remote = [base[0], { text: 'Mjölk', checked: true, confidence: 7 }];
  const m = mergeChecklist(base, local, remote);
  assert.deepEqual(m.items, [
    { text: 'Mat', checked: false, isHeader: true },
    { text: 'Mjölk', checked: true, confidence: 7 },
    { text: 'Ost', checked: false }
  ]);
});

test('images: additions and removals from both sides', () => {
  assert.deepEqual(mergeImages(['a', 'b'], ['a', 'b', 'l'], ['b', 'r']), ['b', 'r', 'l']);
  assert.deepEqual(mergeImages(['a', 'b'], ['a'], ['a', 'b', 'r']), ['a', 'r']);
  assert.deepEqual(mergeImages([], ['x'], ['x']), ['x']);
});

const state = (o) => ({ title: '', content: '', is_checklist: false, items: [], color: '#ffffff', images: [], ...o });

test('note: fields go to whoever changed them, local wins a tie', () => {
  const base = state({ title: 'Jul', content: 'a' });
  const m = mergeNote(base, state({ title: 'Jul', content: 'a\nl', color: '#f28b82' }), state({ title: 'Julklappar', content: 'a\nr' }));
  assert.equal(m.title, 'Julklappar');
  assert.equal(m.color, '#f28b82');
  assert.equal(m.content, 'a\nl\nr');
  assert.equal(typeof m.mapOffset, 'function');
  assert.equal(mergeNote(base, state({ title: 'L', content: 'a' }), state({ title: 'R', content: 'a' })).title, 'L');
});

test('note: remote turned the text into a checklist while local typed a new line', () => {
  const base = state({ content: 'a\nb' });
  const local = state({ content: 'a\nb\nc' });
  const remote = state({ is_checklist: true, items: items('a', { text: 'b', checked: true }) });
  const m = mergeNote(base, local, remote);
  assert.equal(m.is_checklist, true);
  assert.deepEqual(texts(m.items), ['a', '[x] b', 'c']);
  assert.equal(m.content, '');
  assert.equal(m.localIndex, null);
});

test('note: remote turned the checklist into text while local added an item', () => {
  const base = state({ is_checklist: true, items: items('a', 'b') });
  const local = state({ is_checklist: true, items: items('a', 'b', 'c') });
  const remote = state({ content: 'a\nb' });
  const m = mergeNote(base, local, remote);
  assert.equal(m.is_checklist, false);
  assert.equal(m.content, 'a\nb\nc');
  assert.equal(m.mapOffset, null);
});

test('note: nothing local changed means the result is exactly remote', () => {
  const base = state({ title: 't', is_checklist: true, items: items('a', 'b'), images: ['i'] });
  const remote = state({ title: 't2', is_checklist: true, items: items('b', 'z'), images: [] });
  const m = mergeNote(base, base, remote);
  assert.equal(m.title, 't2');
  assert.deepEqual(m.items, remote.items);
  assert.deepEqual(m.images, []);
});
