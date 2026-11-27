// A faster drop-in for makefun-diff 1.0.0: the same patch for every input, computed with a
// leaner Myers search. Lines are interned to small integers (one id per distinct line, shared
// between the two texts), so the search compares integers instead of strings. The search keeps
// the furthest x reached on each diagonal in one flat typed array of rows, one row per edit
// distance and reused across cases, and the
// edit script is rebuilt by walking those rows back down, re-deciding each step with the same
// furthest-x rule and the same deletion-wins tie-break the reference uses. The common prefix
// and suffix are trimmed first, exactly as the reference does, and the patch is then built from
// the runs with the same hunk rules (3 kept lines of context, runs at most 6 kept lines apart
// share a hunk, deletions before insertions, "%" after a line with no trailing newline).

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** Intern one line, returning its small integer id (shared between both texts). */
function intern(line, map) {
  let id = map.get(line);
  if (id === undefined) {
    id = map.size;
    map.set(line, id);
  }
  return id;
}

/** Split a text into its lines (each keeping its "\n", the last one without when absent),
 *  collecting the line strings and their interned ids. The empty text has no lines. */
function splitLines(text, lines, ids, map) {
  let start = 0;
  const len = text.length;
  while (start < len) {
    const nl = text.indexOf('\n', start);
    if (nl === -1) {
      const line = text.slice(start);
      lines.push(line);
      ids.push(intern(line, map));
      break;
    }
    const line = text.slice(start, nl + 1);
    lines.push(line);
    ids.push(intern(line, map));
    start = nl + 1;
  }
}

/**
 * The edit runs of the middle region a[a0..a1) into b[b0..b1), as [kind, count] pairs in
 * order, by the reference rule: common prefix, then common suffix, then Myers's greedy search
 * from the first lines, furthest x per diagonal, deletion on a tie, no move past either end,
 * every run of equal lines followed fully, the first path to both ends winning.
 */
function myersRuns(a, b, a0, a1, b0, b1) {
  const n = a1 - a0;
  const m = b1 - b0;
  if (n === 0 && m === 0) return [];
  const A = a.subarray(a0, a1);
  const B = b.subarray(b0, b1);

  // The rows of furthest x per diagonal, in the flat buffer: row d starts at rowBase(d),
  // the diagonal k at rowBase(d) + k + d + 1, x = old lines consumed, -1 = no path.
  // V is re-read after every ensureRows: growing the buffer replaces it.
  let V = flatRows.buf;
  let x = 0;
  while (x < n && x < m && A[x] === B[x]) x++;
  if (x === n && x === m) return [[KEEP, x]];
  ensureRows(4);
  V = flatRows.buf;
  V[0] = -1;
  V[1] = x;
  V[2] = -1;
  V[3] = -1;
  flatRows.used = 4;

  let foundD = -1;
  let foundK = 0;
  outer: for (let d = 1; ; d++) {
    const base = rowBase(d);
    const prevBase = rowBase(d - 1);
    ensureRows(base + 2 * d + 4);
    V = flatRows.buf;
    V[base] = -1;
    V[base + 2 * d + 2] = -1;
    V[base + 2 * d + 3] = -1;
    let iDel = prevBase - 1;
    let iIns = prevBase + 1;
    for (let k = -d, ci = base + 1; k <= d; k += 2, iDel += 2, iIns += 2, ci += 2) {
      const vDel = iDel >= 0 ? V[iDel] : -1;
      const vIns = V[iIns];
      const xDel = vDel >= 0 && vDel < n ? vDel + 1 : -2;
      const xIns = vIns >= 0 && vIns - k <= m ? vIns : -2;
      if (xDel === -2 && xIns === -2) {
        V[ci] = -1;
        continue;
      }
      let xx = xDel >= xIns ? xDel : xIns;
      let y = xx - k;
      while (xx < n && y < m && A[xx] === B[y]) {
        xx++;
        y++;
      }
      V[ci] = xx;
      if (xx >= n && y >= m) {
        foundD = d;
        foundK = k;
        break outer;
      }
    }
    flatRows.used = base + 2 * d + 4;
  }

  // Walk the rows back down: at each step re-decide the edit from the row below with the
  // same rule, so the snake before it is exactly the one the forward search followed.
  const rev = [];
  let cx = n;
  let cy = m;
  let ck = foundK;
  for (let d = foundD; d >= 1; d--) {
    const prevBase = rowBase(d - 1);
    const iDel = prevBase + ck + d - 1;
    const iIns = prevBase + ck + d + 1;
    const vDel = iDel >= 0 ? V[iDel] : -1;
    const vIns = V[iIns];
    const xDel = vDel >= 0 && vDel < n ? vDel + 1 : -2;
    const xIns = vIns >= 0 && vIns - ck <= m ? vIns : -2;
    let xs;
    let ys;
    let kind;
    if (xDel >= xIns) {
      xs = xDel;
      ys = xDel - ck;
      kind = DELETE;
    } else {
      xs = xIns;
      ys = xIns - ck;
      kind = INSERT;
    }
    const snake = cx - xs;
    if (snake > 0) rev.push([KEEP, snake]);
    rev.push([kind, 1]);
    if (kind === DELETE) {
      cx = xs - 1;
      cy = ys;
      ck -= 1;
    } else {
      cx = xs;
      cy = ys - 1;
      ck += 1;
    }
  }
  if (cx > 0) rev.push([KEEP, cx]);

  // Reverse into order, merging runs of one kind that touch.
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const r = rev[i];
    const last = runs.length ? runs[runs.length - 1] : undefined;
    if (last !== undefined && last[0] === r[0]) last[1] += r[1];
    else runs.push([r[0], r[1]]);
  }
  return runs;
}

/** The rows the search writes, in one flat buffer reused across calls: row d starts at
 *  d * d + 3 * d, holds 2d + 4 slots, and the diagonal k lives at slot k + d + 1. The slots
 *  outside the diagonals are kept at -1, so a step's two reads from the row below never need
 *  a bounds check: a diagonal that does not exist there reads -1, no path. The buffer only
 *  grows, never shrinks, so a later case reuses the room an earlier one needed; every slot a
 *  case reads was written by that case, so the reuse changes nothing it returns. */
const flatRows = { buf: new Int32Array(0), used: 0 };

/** Make room in the rows buffer for size slots, keeping the rows written so far. */
function ensureRows(size) {
  if (flatRows.buf.length >= size) return;
  let cap = flatRows.buf.length || 1024;
  while (cap < size) cap *= 2;
  const next = new Int32Array(cap);
  next.set(flatRows.buf.subarray(0, flatRows.used));
  flatRows.buf = next;
}

/** The first slot of row d in the flat rows buffer. */
function rowBase(d) {
  return d * d + 3 * d;
}
function written(op, line) {
  return line.charCodeAt(line.length - 1) === 10 ? op + line : op + line + '\n%\n';
}

/** make.fun's own patch of input.old into input.new, as one string. */
export function run(input) {
  const aLines = [];
  const bLines = [];
  const aIds = [];
  const bIds = [];
  const map = new Map();
  splitLines(input.old, aLines, aIds, map);
  splitLines(input.new, bLines, bIds, map);
  const a = Int32Array.from(aIds);
  const b = Int32Array.from(bIds);
  const n = aLines.length;
  const m = bLines.length;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  const mid = myersRuns(a, b, prefix, n - suffix, prefix, m - suffix);
  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  for (let i = 0; i < mid.length; i++) {
    const r = mid[i];
    const last = runs.length ? runs[runs.length - 1] : undefined;
    if (last !== undefined && last[0] === r[0]) last[1] += r[1];
    else runs.push([r[0], r[1]]);
  }
  if (suffix > 0) {
    const last = runs.length ? runs[runs.length - 1] : undefined;
    if (last !== undefined && last[0] === KEEP) last[1] += suffix;
    else runs.push([KEEP, suffix]);
  }

  // The change runs: each a stretch of deletions and insertions between two kept lines.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < runs.length; i++) {
    const kind = runs[i][0];
    const count = runs[i][1];
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes.length ? changes[changes.length - 1] : undefined;
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 6 kept lines apart share one.
  const hunks = [];
  for (let i = 0; i < changes.length; i++) {
    const c = changes[i];
    const h = hunks.length ? hunks[hunks.length - 1] : undefined;
    const prev = h ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (let hi = 0; hi < hunks.length; hi++) {
    const h = hunks[hi];
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let ci = 0; ci < h.length; ci++) {
      const c = h[ci];
      for (; at < c.o; at++) out.push(written('=', aLines[at]));
      for (let j = 0; j < c.dels; j++) out.push(written('-', aLines[c.o + j]));
      for (let j = 0; j < c.ins; j++) out.push(written('+', bLines[c.p + j]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', aLines[at]));
  }
  return out.join('');
}
