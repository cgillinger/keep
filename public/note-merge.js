/*
 * Three-way merge for notes, used by the editor when someone else saves the
 * note that is open (see "LIVE CO-EDITING" in app.js).
 *
 * base   = the server version the editor last synced with
 * local  = what is in the editor now
 * remote = the newer server version
 *
 * Text is merged line by line, checklists item by item. Nothing either side
 * wrote is ever dropped: when both changed the same place, both versions are
 * kept (local first). Pure functions, no DOM: loaded as a classic script in the
 * browser (window.NoteMerge) and required directly by the unit tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NoteMerge = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Cap on the LCS table. Beyond it the differing middle is treated as one
  // changed block, which is still correct, only coarser.
  const MAX_CELLS = 1500000;

  // Longest common subsequence of two key arrays, as [indexInA, indexInB] pairs.
  function matchPairs(a, b) {
    const pairs = [];
    const n = a.length, m = b.length;
    let s = 0;
    while (s < n && s < m && a[s] === b[s]) { pairs.push([s, s]); s++; }
    let ea = n, eb = m;
    while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
    const N = ea - s, M = eb - s;
    if (N > 0 && M > 0 && N * M <= MAX_CELLS) {
      const w = M + 1;
      const table = new Uint32Array((N + 1) * w);
      for (let i = N - 1; i >= 0; i--) {
        for (let j = M - 1; j >= 0; j--) {
          table[i * w + j] = a[s + i] === b[s + j]
            ? table[(i + 1) * w + j + 1] + 1
            : Math.max(table[(i + 1) * w + j], table[i * w + j + 1]);
        }
      }
      let i = 0, j = 0;
      while (i < N && j < M) {
        if (a[s + i] === b[s + j]) { pairs.push([s + i, s + j]); i++; j++; }
        else if (table[(i + 1) * w + j] >= table[i * w + j + 1]) i++;
        else j++;
      }
    }
    for (let k = 0; ea + k < n; k++) pairs.push([ea + k, eb + k]);
    return pairs;
  }

  // The gaps between matches: "replace a[start,end) with b[bStart,bEnd)".
  function hunksFrom(pairs, aLen, bLen) {
    const hunks = [];
    let ai = 0, bi = 0;
    for (const [pa, pb] of pairs.concat([[aLen, bLen]])) {
      if (pa > ai || pb > bi) hunks.push({ start: ai, end: pa, bStart: bi, bEnd: pb });
      ai = pa + 1;
      bi = pb + 1;
    }
    return hunks;
  }

  function sameKeys(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  // Merge three key sequences. Returns the merged sequence as entries
  // { b, l, r, src }: indexes into base/local/remote (-1 = no counterpart) and
  // which side's element to take ('l', 'r', or 'b' = unchanged on both sides,
  // where l and r are both set).
  function merge3(kb, kl, kr) {
    const pl = matchPairs(kb, kl), pr = matchPairs(kb, kr);
    const mapL = new Array(kb.length).fill(-1), mapR = new Array(kb.length).fill(-1);
    for (const [b, x] of pl) mapL[b] = x;
    for (const [b, x] of pr) mapR[b] = x;
    const hl = hunksFrom(pl, kb.length, kl.length), hr = hunksFrom(pr, kb.length, kr.length);
    const isInsert = (h) => h.start === h.end;

    const out = [];
    let b = 0, iL = 0, iR = 0;

    // One side changed a stretch the other left alone: take that side's version.
    // When the stretch kept its length the elements are paired one to one, so
    // the caller can still combine per-element fields (a ticked checkbox).
    const emitSingle = (h, side) => {
      const count = h.bEnd - h.bStart;
      const paired = (h.end - h.start) === count;
      const other = side === 'l' ? mapR : mapL;
      for (let k = 0; k < count; k++) {
        const own = h.bStart + k;
        const oth = paired ? other[h.start + k] : -1;
        out.push({
          b: paired ? h.start + k : -1,
          l: side === 'l' ? own : oth,
          r: side === 'r' ? own : oth,
          src: side
        });
      }
    };

    for (;;) {
      const L = hl[iL], R = hr[iR];
      const next = Math.min(L ? L.start : kb.length, R ? R.start : kb.length);
      for (; b < next; b++) out.push({ b, l: mapL[b], r: mapR[b], src: 'b' });
      if (!L && !R) break;

      const lHere = !!L && L.start === b, rHere = !!R && R.start === b;

      // An insertion right in front of a stretch the other side changed does
      // not collide with it: it simply goes first.
      if (lHere && rHere && isInsert(L) !== isInsert(R)) {
        if (isInsert(L)) { emitSingle(L, 'l'); iL++; } else { emitSingle(R, 'r'); iR++; }
        continue;
      }

      // Collect every hunk, from either side, that overlaps the stretch.
      const gl = [], gr = [];
      const s = b;
      let e = b;
      if (lHere) { gl.push(L); e = Math.max(e, L.end); iL++; }
      if (rHere) { gr.push(R); e = Math.max(e, R.end); iR++; }
      for (let grew = true; grew;) {
        grew = false;
        if (hl[iL] && hl[iL].start < e) { gl.push(hl[iL]); e = Math.max(e, hl[iL].end); iL++; grew = true; }
        if (hr[iR] && hr[iR].start < e) { gr.push(hr[iR]); e = Math.max(e, hr[iR].end); iR++; grew = true; }
      }

      if (gr.length === 0) emitSingle(gl[0], 'l');
      else if (gl.length === 0) emitSingle(gr[0], 'r');
      else {
        // Both sides changed base[s,e). Each side's version of that stretch:
        const span = (g, map) => [
          g[0].start === s ? g[0].bStart : map[s],
          g[g.length - 1].end === e ? g[g.length - 1].bEnd : map[e - 1] + 1
        ];
        const [lStart, lEnd] = span(gl, mapL);
        const [rStart, rEnd] = span(gr, mapR);
        if (sameKeys(kl.slice(lStart, lEnd), kr.slice(rStart, rEnd))) {
          // Both made the same change.
          for (let k = 0; k < lEnd - lStart; k++) out.push({ b: -1, l: lStart + k, r: rStart + k, src: 'l' });
        } else {
          // Keep both: the local version as it stands, then what the remote
          // side wrote there (minus anything the local version already has).
          const seen = new Set();
          for (let li = lStart; li < lEnd; li++) { out.push({ b: -1, l: li, r: -1, src: 'l' }); seen.add(kl[li]); }
          for (const h of gr) {
            for (let ri = h.bStart; ri < h.bEnd; ri++) {
              if (!seen.has(kr[ri])) out.push({ b: -1, l: -1, r: ri, src: 'r' });
            }
          }
        }
      }
      b = e;
    }
    return out;
  }

  const pick = (base, local, remote) => (local !== base ? local : remote);

  // Line-based merge. `mapOffset` translates a caret position in `local` to the
  // matching position in the merged text.
  function mergeText(base, local, remote) {
    if (local === remote || remote === base) return { text: local, mapOffset: (o) => o };
    const B = base.split('\n'), L = local.split('\n'), R = remote.split('\n');
    const entries = merge3(B, L, R);
    const lines = entries.map(en => (en.src === 'r' ? R[en.r] : L[en.l]));
    const text = lines.join('\n');

    const mapOffset = (offset) => {
      let line = 0, col = Math.max(0, Math.min(offset, local.length));
      while (line < L.length - 1 && col > L[line].length) { col -= L[line].length + 1; line++; }
      const lineToOut = new Array(L.length).fill(-1);
      entries.forEach((en, i) => { if (en.l >= 0) lineToOut[en.l] = i; });
      const startOf = (outLine) => {
        let pos = 0;
        for (let i = 0; i < outLine; i++) pos += lines[i].length + 1;
        return pos;
      };
      if (lineToOut[line] >= 0) return startOf(lineToOut[line]) + Math.min(col, lines[lineToOut[line]].length);
      // The caret's line was removed by the other side: go to the next line that survived.
      for (let l = line + 1; l < L.length; l++) if (lineToOut[l] >= 0) return startOf(lineToOut[l]);
      return text.length;
    };
    return { text, mapOffset };
  }

  const itemKey = (item) => (item.isHeader === true ? 'H' : 'I') + '\u0000' + item.text;

  // Item-based merge. Items are matched by text; a ticked/unticked box is
  // combined separately, so one person ticking an item while the other edits
  // its text keeps both. `localIndex[i]` is the index in `local` that merged
  // item i came from (-1 = new from remote), for reusing the editor's rows.
  function mergeChecklist(base, local, remote) {
    const entries = merge3(base.map(itemKey), local.map(itemKey), remote.map(itemKey));
    const items = entries.map(en => {
      const li = en.l >= 0 ? local[en.l] : null;
      const ri = en.r >= 0 ? remote[en.r] : null;
      const bi = en.b >= 0 ? base[en.b] : null;
      const item = Object.assign({}, en.src === 'r' ? ri : li);
      if (li && ri && item.isHeader !== true) {
        item.checked = bi ? pick(!!bi.checked, !!li.checked, !!ri.checked) : !!li.checked;
      }
      return item;
    });
    return { items, localIndex: entries.map(en => en.l) };
  }

  const linesToItems = (text) => text.split('\n').map(l => l.trim()).filter(Boolean).map(l => ({ text: l, checked: false }));
  const asItems = (s) => (s.is_checklist ? s.items : linesToItems(s.content));
  const asText = (s) => (s.is_checklist ? s.items.map(i => i.text).join('\n') : s.content);

  function mergeImages(base, local, remote) {
    const out = remote.filter(img => !(base.includes(img) && !local.includes(img)));
    for (const img of local) if (!base.includes(img) && !out.includes(img)) out.push(img);
    return out;
  }

  // Merge whole editor states: { title, content, is_checklist, items, color, images }.
  // Single-valued fields (title, colour, text/checklist mode) go to whoever
  // changed them, local winning when both did. If one side switched between
  // text and checklist, the other side's edits are carried over into the new mode.
  // Extra result fields: `mapOffset` (text mode, when local was text too) and
  // `localIndex` (checklist mode, when local was a checklist too), else null.
  function mergeNote(base, local, remote) {
    const is_checklist = pick(!!base.is_checklist, !!local.is_checklist, !!remote.is_checklist);
    const out = {
      title: pick(base.title, local.title, remote.title),
      color: pick(base.color, local.color, remote.color),
      is_checklist,
      images: mergeImages(base.images, local.images, remote.images),
      content: '',
      items: [],
      mapOffset: null,
      localIndex: null
    };
    if (is_checklist) {
      const m = mergeChecklist(asItems(base), asItems(local), asItems(remote));
      out.items = m.items;
      if (local.is_checklist) {
        out.localIndex = m.localIndex;
        out.content = pick(base.content, local.content, remote.content);
      } else {
        // Local text was just folded into the items; don't keep a hidden copy.
        out.content = remote.is_checklist ? remote.content : '';
      }
    } else {
      const m = mergeText(asText(base), asText(local), asText(remote));
      out.content = m.text;
      if (!local.is_checklist) out.mapOffset = m.mapOffset;
    }
    return out;
  }

  return { mergeText, mergeChecklist, mergeImages, mergeNote };
});
