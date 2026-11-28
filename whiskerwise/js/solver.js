/* Whiskerwise — puzzle solvers.
 *
 * Two solvers live here:
 *  1. A fast bitmask backtracking search that counts solutions (used to prove uniqueness).
 *  2. A human-style logical solver that applies named deduction techniques one step at a time.
 *     It grades puzzle difficulty during generation and powers the in-game hint system.
 *
 * Units: indices 0..n-1 are rows, n..2n-1 are columns, 2n..3n-1 are regions.
 */
(function (root) {
  'use strict';

  // Technique levels. Higher = harder for a human to spot.
  const LEVEL = {
    SINGLE: 1,        // a unit has only one open cell
    LINE: 2,          // region confined to a line / line confined to a region
    BLOCKER: 2,       // a cat here would wipe out another unit
    PAIR: 3,          // two units confined to two lines/regions
    SUBSET: 4,        // three or more units confined together
    CONTRADICTION: 5, // assuming a cat leads to a dead end a few steps later
  };

  /** Precompute everything that depends only on the board layout. */
  function createContext(n, regions) {
    const N = n * n;
    const unitCells = [];
    for (let r = 0; r < n; r++) {
      const cells = [];
      for (let c = 0; c < n; c++) cells.push(r * n + c);
      unitCells.push(cells);
    }
    for (let c = 0; c < n; c++) {
      const cells = [];
      for (let r = 0; r < n; r++) cells.push(r * n + c);
      unitCells.push(cells);
    }
    for (let g = 0; g < n; g++) unitCells.push([]);
    for (let i = 0; i < N; i++) unitCells[2 * n + regions[i]].push(i);

    const cellUnits = new Array(N);
    for (let i = 0; i < N; i++) {
      cellUnits[i] = [Math.floor(i / n), n + (i % n), 2 * n + regions[i]];
    }

    // attack[i] = list of cells that a cat on i rules out (excluding i itself).
    const attack = new Array(N);
    const attackSet = new Uint8Array(N * N);
    for (let i = 0; i < N; i++) {
      const r1 = Math.floor(i / n), c1 = i % n;
      const list = [];
      for (let j = 0; j < N; j++) {
        if (j === i) continue;
        const r2 = Math.floor(j / n), c2 = j % n;
        if (r1 === r2 || c1 === c2 || regions[i] === regions[j] ||
            (Math.abs(r1 - r2) <= 1 && Math.abs(c1 - c2) <= 1)) {
          list.push(j);
          attackSet[i * N + j] = 1;
        }
      }
      attack[i] = list;
    }
    return { n, N, regions, unitCells, cellUnits, attack, attackSet };
  }

  function createState(ctx) {
    return {
      cand: new Uint8Array(ctx.N).fill(1),
      cat: new Uint8Array(ctx.N),
      solved: new Uint8Array(3 * ctx.n),
    };
  }

  function cloneState(s) {
    return { cand: s.cand.slice(), cat: s.cat.slice(), solved: s.solved.slice() };
  }

  function placeCat(ctx, s, i) {
    s.cat[i] = 1;
    s.cand[i] = 0;
    const a = ctx.attack[i];
    for (let k = 0; k < a.length; k++) s.cand[a[k]] = 0;
    const u = ctx.cellUnits[i];
    s.solved[u[0]] = 1; s.solved[u[1]] = 1; s.solved[u[2]] = 1;
  }

  function applyStep(ctx, s, step) {
    if (step.place !== undefined) placeCat(ctx, s, step.place);
    if (step.elim) for (const i of step.elim) s.cand[i] = 0;
  }

  function unitCandidates(ctx, s) {
    const out = new Array(3 * ctx.n);
    for (let u = 0; u < 3 * ctx.n; u++) {
      if (s.solved[u]) { out[u] = null; continue; }
      const list = [];
      const cells = ctx.unitCells[u];
      for (let k = 0; k < cells.length; k++) if (s.cand[cells[k]]) list.push(cells[k]);
      out[u] = list;
    }
    return out;
  }

  /** Returns the unit index of a dead unit (unsolved, no candidates), or -1. */
  function findContradiction(ctx, s, uc) {
    uc = uc || unitCandidates(ctx, s);
    for (let u = 0; u < uc.length; u++) if (uc[u] && uc[u].length === 0) return u;
    return -1;
  }

  function isSolved(ctx, s) {
    let count = 0;
    for (let i = 0; i < ctx.N; i++) count += s.cat[i];
    return count === ctx.n;
  }

  // ---- individual techniques -------------------------------------------------

  function findSingle(ctx, s, uc) {
    const n = ctx.n;
    // Regions first: "this colour has one spot left" reads most naturally.
    const order = [];
    for (let u = 2 * n; u < 3 * n; u++) order.push(u);
    for (let u = 0; u < 2 * n; u++) order.push(u);
    for (const u of order) {
      if (uc[u] && uc[u].length === 1) {
        return { level: LEVEL.SINGLE, kind: 'single', unit: u, place: uc[u][0], focus: ctx.unitCells[u] };
      }
    }
    return null;
  }

  function findLine(ctx, s, uc) {
    const n = ctx.n;
    // Region whose open cells share a row/column -> clear the rest of that line.
    for (let g = 2 * n; g < 3 * n; g++) {
      const list = uc[g];
      if (!list || list.length < 2) continue;
      for (const axis of [0, 1]) {
        const line = ctx.cellUnits[list[0]][axis];
        if (!list.every((i) => ctx.cellUnits[i][axis] === line)) continue;
        const elim = uc[line].filter((i) => ctx.regions[i] !== g - 2 * n);
        if (elim.length) return { level: LEVEL.LINE, kind: 'region-in-line', unit: g, line, elim, focus: list };
      }
    }
    // Line whose open cells all belong to one region -> clear the rest of that region.
    for (let l = 0; l < 2 * n; l++) {
      const list = uc[l];
      if (!list || list.length < 2) continue;
      const g = ctx.regions[list[0]];
      if (!list.every((i) => ctx.regions[i] === g)) continue;
      const elim = uc[2 * n + g].filter((i) => ctx.cellUnits[i][l < n ? 0 : 1] !== l);
      if (elim.length) return { level: LEVEL.LINE, kind: 'line-in-region', unit: l, region: 2 * n + g, elim, focus: list };
    }
    return null;
  }

  function findBlocker(ctx, s, uc) {
    const N = ctx.N;
    for (let c = 0; c < N; c++) {
      if (!s.cand[c]) continue;
      const own = ctx.cellUnits[c];
      for (let u = 0; u < uc.length; u++) {
        const list = uc[u];
        if (!list || list.length === 0) continue;
        if (u === own[0] || u === own[1] || u === own[2]) continue;
        let all = true;
        for (let k = 0; k < list.length; k++) {
          if (!ctx.attackSet[c * N + list[k]]) { all = false; break; }
        }
        if (all) return { level: LEVEL.BLOCKER, kind: 'blocker', cell: c, unit: u, elim: [c], focus: list };
      }
    }
    return null;
  }

  function combinations(arr, k, cb) {
    const combo = [];
    function rec(start) {
      if (combo.length === k) return cb(combo.slice());
      for (let i = start; i <= arr.length - (k - combo.length); i++) {
        combo.push(arr[i]);
        const res = rec(i + 1);
        combo.pop();
        if (res) return res;
      }
      return null;
    }
    return rec(0);
  }

  // Unit "types": 0 rows, 1 cols, 2 regions. Pairs (A, B): k A-units whose open cells sit inside k B-units.
  const SUBSET_PAIRS = [[2, 0], [2, 1], [0, 2], [1, 2], [0, 1], [1, 0]];

  function findSubset(ctx, s, uc, k) {
    const n = ctx.n;
    for (const [ta, tb] of SUBSET_PAIRS) {
      const aUnits = [];
      for (let u = ta * n; u < (ta + 1) * n; u++) if (uc[u] && uc[u].length) aUnits.push(u);
      if (aUnits.length <= k) continue;
      const res = combinations(aUnits, k, (combo) => {
        const bSet = new Set();
        for (const u of combo) {
          for (const i of uc[u]) bSet.add(ctx.cellUnits[i][tb]);
          if (bSet.size > k) return null;
        }
        if (bSet.size !== k) return null;
        const inA = new Set();
        for (const u of combo) for (const i of uc[u]) inA.add(i);
        const elim = [];
        for (const b of bSet) for (const i of uc[b]) if (!inA.has(i) && !combo.includes(ctx.cellUnits[i][ta])) elim.push(i);
        if (!elim.length) return null;
        const focus = [];
        for (const u of combo) for (const i of uc[u]) focus.push(i);
        return {
          level: k === 2 ? LEVEL.PAIR : LEVEL.SUBSET, kind: 'subset', k,
          units: combo, lines: Array.from(bSet).sort((a, b) => a - b), elim, focus,
        };
      });
      if (res) return res;
    }
    return null;
  }

  /** Cheap propagation used inside contradiction search: singles + line techniques only. */
  function propagate(ctx, s, maxSteps) {
    for (let step = 0; step < maxSteps; step++) {
      const uc = unitCandidates(ctx, s);
      const dead = findContradiction(ctx, s, uc);
      if (dead >= 0) return { dead, steps: step };
      if (isSolved(ctx, s)) return { dead: -1, steps: step };
      const st = findSingle(ctx, s, uc) || findLine(ctx, s, uc);
      if (!st) return { dead: -1, steps: step };
      applyStep(ctx, s, st);
    }
    return { dead: -1, steps: maxSteps };
  }

  function findContradictionStep(ctx, s) {
    let best = null;
    for (let c = 0; c < ctx.N; c++) {
      if (!s.cand[c]) continue;
      const t = cloneState(s);
      placeCat(ctx, t, c);
      const res = propagate(ctx, t, 3 * ctx.n);
      if (res.dead >= 0 && (!best || res.steps < best.depth)) {
        best = { level: LEVEL.CONTRADICTION, kind: 'contradiction', cell: c, unit: res.dead, depth: res.steps, elim: [c], focus: [c] };
        if (res.steps === 0) break;
      }
    }
    return best;
  }

  /** Finds the easiest available deduction in the current state (or null when stuck). */
  function findStep(ctx, s, maxLevel) {
    maxLevel = maxLevel || LEVEL.CONTRADICTION;
    const uc = unitCandidates(ctx, s);
    const dead = findContradiction(ctx, s, uc);
    if (dead >= 0) return { kind: 'dead', unit: dead, level: 0 };
    return findSingle(ctx, s, uc) ||
      (maxLevel >= LEVEL.LINE && (findLine(ctx, s, uc) || findBlocker(ctx, s, uc))) ||
      (maxLevel >= LEVEL.PAIR && findSubset(ctx, s, uc, 2)) ||
      (maxLevel >= LEVEL.SUBSET && (findSubset(ctx, s, uc, 3) || findSubset(ctx, s, uc, 4))) ||
      (maxLevel >= LEVEL.CONTRADICTION && findContradictionStep(ctx, s)) ||
      null;
  }

  /** Solve with logic only and report how hard that was. */
  function rate(ctx, maxLevel) {
    const s = createState(ctx);
    const counts = [0, 0, 0, 0, 0, 0];
    let score = 0, top = 0, steps = 0;
    // Count of immediate forced placements on the empty board: a proxy for "obvious starts".
    const first = unitCandidates(ctx, s);
    let openingSingles = 0;
    for (let u = 0; u < first.length; u++) if (first[u] && first[u].length === 1) openingSingles++;
    const weights = [0, 1, 3, 3, 8, 14, 22];
    while (!isSolved(ctx, s)) {
      const st = findStep(ctx, s, maxLevel);
      if (!st || st.kind === 'dead') return { solved: false, counts, score, maxLevel: top, steps, openingSingles };
      counts[st.level]++;
      score += weights[st.level];
      if (st.level > top) top = st.level;
      applyStep(ctx, s, st);
      steps++;
    }
    return { solved: true, counts, score, maxLevel: top, steps, openingSingles };
  }

  /**
   * Exhaustive search. Returns up to `limit` solutions, each as an array of column indices per row.
   * Bitmask backtracking, row by row; adjacent rows can't use neighbouring columns.
   */
  function findSolutions(n, regions, limit) {
    limit = limit || 2;
    const out = [];
    const cols = new Array(n);
    function rec(r, colMask, regMask, prev) {
      if (r === n) { out.push(cols.slice()); return out.length >= limit; }
      for (let c = 0; c < n; c++) {
        if (colMask & (1 << c)) continue;
        if (prev >= 0 && Math.abs(prev - c) <= 1) continue;
        const g = regions[r * n + c];
        if (regMask & (1 << g)) continue;
        cols[r] = c;
        if (rec(r + 1, colMask | (1 << c), regMask | (1 << g), c)) return true;
      }
      return false;
    }
    rec(0, 0, 0, -1);
    return out;
  }

  const api = {
    LEVEL, createContext, createState, cloneState, placeCat, applyStep,
    unitCandidates, findContradiction, findStep, isSolved, rate, findSolutions,
  };
  root.WW = root.WW || {};
  root.WW.solver = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
