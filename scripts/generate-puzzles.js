#!/usr/bin/env node
// Run from repo root: node scripts/generate-puzzles.js
// Outputs inc/puzzles-1.json … inc/puzzles-4.json (1500 puzzles each)

const fs   = require('fs');
const path = require('path');

const COUNT = 1500;

// Cage-size bias per difficulty level.
// Returns the maximum size a cage is allowed to grow to.
function getMaxCageSize(level) {
  const r = Math.random();
  switch (level) {
    case 1: return r < 0.5 ? 2 : 3;                           // 50% 2-cell, 50% 3-cell
    case 2: return r < 0.3 ? 2 : r < 0.7 ? 3 : 4;            // 30% 2, 40% 3, 30% 4
    case 3: return 2 + Math.floor(r * 4);                     // 25% each: 2, 3, 4, 5
    case 4: return r < 0.2 ? 3 : r < 0.6 ? 4 : 5;            // 20% 3, 40% 4, 40% 5
    default: return 3;
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function getNeighbors(idx) {
  const row = Math.floor(idx / 9);
  const col = idx % 9;
  const nb  = [];
  if (row > 0) nb.push((row - 1) * 9 + col);
  if (row < 8) nb.push((row + 1) * 9 + col);
  if (col > 0) nb.push(row * 9 + (col - 1));
  if (col < 8) nb.push(row * 9 + (col + 1));
  return nb;
}

// ─── Sudoku solution generator ────────────────────────────────────────────────

function generateSolution() {
  const grid = new Array(81).fill(0);

  function isValid(pos, val) {
    const row = Math.floor(pos / 9);
    const col = pos % 9;
    const br  = Math.floor(row / 3) * 3;
    const bc  = Math.floor(col / 3) * 3;
    for (let i = 0; i < 9; i++) {
      if (grid[row * 9 + i] === val) return false;
      if (grid[i * 9 + col] === val) return false;
    }
    for (let r = br; r < br + 3; r++)
      for (let c = bc; c < bc + 3; c++)
        if (grid[r * 9 + c] === val) return false;
    return true;
  }

  function solve(pos) {
    if (pos === 81) return true;
    const digits = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    for (const d of digits) {
      if (isValid(pos, d)) {
        grid[pos] = d;
        if (solve(pos + 1)) return true;
        grid[pos] = 0;
      }
    }
    return false;
  }

  solve(0);
  return grid;
}

// ─── Cage carver ─────────────────────────────────────────────────────────────

function carveCages(solution, level) {
  const cageGrid = new Array(81).fill(-1);
  const cages    = [];
  const uncaged  = new Set(Array.from({ length: 81 }, (_, i) => i));

  function growCage(start) {
    const maxSize  = getMaxCageSize(level);
    const cells    = [start];
    const usedVals = new Set([solution[start]]);
    uncaged.delete(start);

    while (cells.length < maxSize) {
      const candidates = new Set();
      for (const c of cells)
        for (const nb of getNeighbors(c))
          if (uncaged.has(nb) && !usedVals.has(solution[nb]))
            candidates.add(nb);
      if (candidates.size === 0) break;
      const arr  = [...candidates];
      const next = arr[Math.floor(Math.random() * arr.length)];
      cells.push(next);
      usedVals.add(solution[next]);
      uncaged.delete(next);
    }
    return cells;
  }

  while (uncaged.size > 0) {
    const arr   = [...uncaged];
    const start = arr[Math.floor(Math.random() * arr.length)];
    const cells = growCage(start);
    const id    = cages.length;
    const sum   = cells.reduce((s, c) => s + solution[c], 0);
    cells.sort((a, b) => a - b);
    cells.forEach(c => { cageGrid[c] = id; });
    cages.push({ id, sum, cells });
  }

  // Merge 1-cell cages into a compatible adjacent cage
  for (let i = 0; i < cages.length; i++) {
    if (cages[i].cells.length !== 1) continue;
    const solo    = cages[i].cells[0];
    const soloVal = solution[solo];
    for (const nb of shuffle(getNeighbors(solo))) {
      const nbCage = cages[cageGrid[nb]];
      if (nbCage.cells.length >= 5) continue;
      if (nbCage.cells.some(c => solution[c] === soloVal)) continue;
      nbCage.cells.push(solo);
      nbCage.cells.sort((a, b) => a - b);
      nbCage.sum += soloVal;
      cageGrid[solo]  = nbCage.id;
      cages[i].cells  = [];
      break;
    }
  }

  // Re-index after merges
  const valid = cages.filter(c => c.cells.length > 0);
  const remap = new Array(cages.length).fill(-1);
  valid.forEach((cage, newId) => { remap[cage.id] = newId; cage.id = newId; });
  for (let i = 0; i < 81; i++) cageGrid[i] = remap[cageGrid[i]];

  return { cageGrid, cages: valid };
}

// ─── Compact serialisation ────────────────────────────────────────────────────

function serialise({ solution, cageGrid, cages }) {
  return [solution.join(''), cageGrid, cages.map(c => [c.sum, c.cells])];
}

// ─── Main ─────────────────────────────────────────────────────────────────────

for (const level of [1, 2, 3, 4]) {
  const label = { 1: 'Starter', 2: 'Easy', 3: 'Medium', 4: 'Hard' }[level];
  process.stdout.write(`\nLevel ${level} (${label}):\n`);

  const puzzles = [];
  for (let i = 0; i < COUNT; i++) {
    if (i % 100 === 0) process.stdout.write(`  ${i}/${COUNT}...\r`);
    const solution            = generateSolution();
    const { cageGrid, cages } = carveCages(solution, level);
    puzzles.push(serialise({ solution, cageGrid, cages }));
  }

  const out = path.join(__dirname, '..', 'inc', `puzzles-${level}.json`);
  fs.writeFileSync(out, JSON.stringify(puzzles));
  const kb = (fs.statSync(out).size / 1024).toFixed(1);
  console.log(`  Done → ${out} (${kb} KB)`);
}

console.log('\nAll done.');
