// Puzzle pool — filled by loadPuzzles() in game.js from inc/puzzles-{n}.json
let PUZZLE  = null;
let PUZZLES = [];

// Active difficulty level (1–4); persisted in localStorage
let currentDifficulty = 3;

// ─────────────────────────────────────────────────────────────────────────────
// Compact deserialiser
// puzzles-N.json stores each puzzle as [solutionStr, cageGrid, [[sum, cells], ...]]
// ─────────────────────────────────────────────────────────────────────────────

function parsePuzzle([solStr, cageGrid, cageData]) {
  return {
    solution: solStr.split('').map(Number),
    cageGrid,
    cages: cageData.map(([sum, cells], id) => ({ id, sum, cells })),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// localStorage — tracks seen puzzle indices per difficulty level separately
// ─────────────────────────────────────────────────────────────────────────────

const LS_DIFFICULTY = 'ks_difficulty';

function seenKey() { return `ks_seen_${currentDifficulty}`; }

function getSeenSet() {
  try { return new Set(JSON.parse(localStorage.getItem(seenKey()) || '[]')); }
  catch { return new Set(); }
}

function markSeen(id) {
  const seen = getSeenSet();
  seen.add(id);
  localStorage.setItem(seenKey(), JSON.stringify([...seen]));
}

// Pick a random index the player hasn't seen yet at the current difficulty.
// When all 1500 are exhausted the seen list resets silently.
function nextUnseenPuzzleIndex() {
  const seen   = getSeenSet();
  let   unseen = PUZZLES.map((_, i) => i).filter(i => !seen.has(i));
  if (unseen.length === 0) {
    localStorage.removeItem(seenKey());
    unseen = PUZZLES.map((_, i) => i);
  }
  return unseen[Math.floor(Math.random() * unseen.length)];
}
