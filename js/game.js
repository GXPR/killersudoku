// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────

const TIMER_TOTAL = 20 * 60;

// 27 pastel cage colors (user-specified); cage 28 wraps back to index 0
const CAGE_COLOR_HEX = [
  '#ff6b6b', '#4ecdc4', '#45b7d1', '#96ceb4', '#ffeaa7',
  '#dfe6e9', '#fd79a8', '#a29bfe', '#74b9ff', '#55efc4',
  '#fab1a0', '#e17055', '#00b894', '#0984e3', '#6c5ce7',
  '#e84393', '#00cec9', '#fdcb6e', '#e056fd', '#686de0',
  '#ff9f43', '#ee5a24', '#0097e6', '#8e44ad', '#16a085',
  '#c0392b', '#2980b9',
];

function hexRgba(hex, a) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${a})`;
}

// Applied at 0.35 opacity on the dark background → soft pastel effect
const CAGE_COLORS = Array.from({ length: 28 }, (_, i) =>
  hexRgba(CAGE_COLOR_HEX[i % CAGE_COLOR_HEX.length], 0.35)
);

// ─────────────────────────────────────────────────────────────────────────────
// State
// ─────────────────────────────────────────────────────────────────────────────

let puzzleIndex = 0;

const state = {
  pencilMarks:    Array.from({ length: 81 }, () => new Set()),
  definitive:     new Array(81).fill(0),
  selectedCells:  new Set(),   // cells highlighted for input
  trackedCageIds: new Set(),   // badge-selected cages for cumulative sidebar sum
  activeCageId:   null,        // cage shown in combinations panel
  focusedCell:    null,
  definitiveMode: false,
  secondsLeft:    TIMER_TOTAL,
  timerInterval:  null,
  paused:         false,
  gameOver:       false,
  cheating:       false,
  cheatTimer:     null,
  revealed:       false,       // solution revealed after player stops on loss
  cheatCount:     0,           // number of times cheat was activated this game
  combinations:   new Map(),   // "sum,size" → string[]
  dimmedCombos:   new Map(),   // cageId → Set<comboStr>
};

// DOM cache — populated in buildGrid, used in renderCell for speed
const cellCache = new Array(81);

// ─────────────────────────────────────────────────────────────────────────────
// Combinations CSV
// ─────────────────────────────────────────────────────────────────────────────

async function loadCombinations() {
  try {
    const res  = await fetch('inc/combinations.csv');
    const text = await res.text();
    state.combinations = parseCSV(text);
  } catch (e) {
    console.warn('combinations.csv not loaded', e);
  }
}

async function loadPuzzles(difficulty) {
  const res = await fetch(`inc/puzzles-${difficulty}.json`);
  const raw = await res.json();
  PUZZLES   = raw.map(parsePuzzle);
}

function parseCSV(text) {
  const map = new Map();
  // Dutch headers like ;"2 cellen\n" span two lines — normalize first
  const normalized = text.replace(/;"(\d+) cellen\n"/g, (_, n) => `;SECTION_${n};`);
  const lines = normalized.split('\n');
  let size = 0;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || !line.startsWith(';')) continue;
    const sec = line.match(/SECTION_(\d+)/);
    if (sec) { size = parseInt(sec[1]); continue; }
    if (line.startsWith(';Som')) continue;
    const parts = line.split(';').filter(p => p.trim() !== '');
    if (parts.length < 2) continue;
    const sum = parseInt(parts[0]);
    if (isNaN(sum) || size === 0) continue;
    const combos = parts.slice(1).filter(p => /^\d+$/.test(p));
    if (combos.length > 0) map.set(`${sum},${size}`, combos);
  }
  return map;
}

// ─────────────────────────────────────────────────────────────────────────────
// Grid — built once per game, then updated in place via renderCell
// ─────────────────────────────────────────────────────────────────────────────

function buildGrid() {
  const grid = document.getElementById('grid');
  grid.innerHTML = '';

  // Find topmost cell for each cage (receives the sum badge)
  const cageTopCell = new Map();
  for (const cage of PUZZLE.cages) {
    cageTopCell.set(cage.id, Math.min(...cage.cells));
  }

  for (let idx = 0; idx < 81; idx++) {
    const cageId = PUZZLE.cageGrid[idx];
    const cage   = PUZZLE.cages[cageId];

    const cell = document.createElement('div');
    cell.className   = 'cell';
    cell.dataset.idx = idx;
    cell.setAttribute('style',
      `background-color:${CAGE_COLORS[cageId]};${cellBorders(idx)}`);

    // Cage sum badge — only on the topmost cell of each cage
    if (cageTopCell.get(cageId) === idx) {
      const badge = document.createElement('span');
      badge.className      = 'cage-sum';
      badge.textContent    = cage.sum;
      badge.dataset.cageId = cageId;
      badge.addEventListener('click', onBadgeClick);
      cell.appendChild(badge);
    }

    // Pencil mark 3×3 sub-grid
    const pmGrid = document.createElement('div');
    pmGrid.className = 'pencil-grid';
    for (let d = 1; d <= 9; d++) {
      const pm = document.createElement('span');
      pm.className     = 'pm';
      pm.dataset.digit = d;
      pmGrid.appendChild(pm);
    }
    cell.appendChild(pmGrid);

    // Definitive value
    const defSpan = document.createElement('span');
    defSpan.className = 'def-val';
    cell.appendChild(defSpan);

    // Correct-answer annotation shown when player stops after losing
    const revealSpan = document.createElement('span');
    revealSpan.className = 'reveal-val';
    cell.appendChild(revealSpan);

    cell.addEventListener('click', onCellClick);
    cellCache[idx] = cell;
    grid.appendChild(cell);
  }
}

function cellBorders(idx) {
  const row = Math.floor(idx / 9);
  const col = idx % 9;
  const outer = '3px solid rgba(255,255,255,0.7)';

  const bt = row === 0 ? outer : 'none';
  const bl = col === 0 ? outer : 'none';

  let br, bb;

  if (col === 8) {
    br = outer;
  } else {
    const sameCage = PUZZLE.cageGrid[idx + 1] === PUZZLE.cageGrid[idx];
    if (sameCage) {
      br = '1px solid transparent';
    } else {
      br = Math.floor(col / 3) !== Math.floor((col + 1) / 3)
        ? '2px dashed rgba(255,255,255,0.5)'
        : '1.5px dashed rgba(255,255,255,0.35)';
    }
  }

  if (row === 8) {
    bb = outer;
  } else {
    const sameCage = PUZZLE.cageGrid[idx + 9] === PUZZLE.cageGrid[idx];
    if (sameCage) {
      bb = '1px solid transparent';
    } else {
      bb = Math.floor(row / 3) !== Math.floor((row + 1) / 3)
        ? '2px dashed rgba(255,255,255,0.5)'
        : '1.5px dashed rgba(255,255,255,0.35)';
    }
  }

  return `border-top:${bt};border-left:${bl};border-right:${br};border-bottom:${bb}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Render
// ─────────────────────────────────────────────────────────────────────────────

// Returns selected cells that create a same-cage conflict in D mode.
function getConflictCells() {
  if (!state.definitiveMode || state.selectedCells.size < 2) return new Set();
  const cageCount = new Map();
  for (const ci of state.selectedCells) {
    const cid = PUZZLE.cageGrid[ci];
    cageCount.set(cid, (cageCount.get(cid) || 0) + 1);
  }
  const conflicts = new Set();
  for (const ci of state.selectedCells) {
    if ((cageCount.get(PUZZLE.cageGrid[ci]) || 0) > 1) conflicts.add(ci);
  }
  return conflicts;
}

function renderAll() {
  const conflicts  = getConflictCells();
  const allFilled  = !state.definitive.includes(0);
  const allCorrect = allFilled && state.definitive.every((d, i) => d === PUZZLE.solution[i]);
  const showErrors = allFilled && !allCorrect;

  for (let i = 0; i < 81; i++) renderCell(i, conflicts, showErrors);
  renderSidebar();
  syncButtonStates();

  // Trigger win when all cells are correct
  if (allCorrect && !state.gameOver) endGame(true);
}

function renderCell(idx, conflicts, showErrors) {
  const cell      = cellCache[idx];
  const defEl     = cell.querySelector('.def-val');
  const pmGrid    = cell.querySelector('.pencil-grid');
  const badge     = cell.querySelector('.cage-sum');
  const revealEl  = cell.querySelector('.reveal-val');

  // Always reset reveal annotations first
  defEl.classList.remove('reveal-hint');
  revealEl.textContent = '';

  // Revealed state: show full solution, takes priority over everything
  if (state.revealed) {
    cell.classList.remove('selected', 'tracked', 'warning', 'incorrect', 'cheating');
    pmGrid.style.display = 'none';
    const correct = PUZZLE.solution[idx];
    const def     = state.definitive[idx];
    if (!def) {
      // Empty cell — show correct answer greyed in the main slot
      defEl.textContent = correct;
      defEl.classList.add('reveal-hint');
    } else if (def !== correct) {
      // Wrong cell — player's answer stays red, correct answer in corner
      defEl.textContent    = def;
      revealEl.textContent = correct;
      cell.classList.add('incorrect');
    } else {
      // Correct cell — show normally
      defEl.textContent = def;
    }
    return;
  }

  // Exactly one state class — priority: incorrect > warning > selected > tracked
  cell.classList.remove('selected', 'tracked', 'warning', 'incorrect');
  const def = state.definitive[idx];
  if (showErrors && def && def !== PUZZLE.solution[idx]) {
    cell.classList.add('incorrect');
  } else if (conflicts && conflicts.has(idx)) {
    cell.classList.add('warning');
  } else if (state.selectedCells.has(idx)) {
    cell.classList.add('selected');
  } else if (state.trackedCageIds.has(PUZZLE.cageGrid[idx])) {
    cell.classList.add('tracked');
  }

  // Badge highlight when cage is tracked
  if (badge) {
    badge.classList.toggle('tracked', state.trackedCageIds.has(parseInt(badge.dataset.cageId)));
  }

  // Cheat preview
  if (state.cheating && !def) {
    cell.classList.add('cheating');
    defEl.textContent    = PUZZLE.solution[idx];
    pmGrid.style.display = 'none';
    return;
  }
  cell.classList.remove('cheating');

  if (def) {
    defEl.textContent    = def;
    pmGrid.style.display = 'none';
  } else {
    defEl.textContent    = '';
    pmGrid.style.display = 'grid';
    const marks = state.pencilMarks[idx];
    for (let d = 1; d <= 9; d++) {
      pmGrid.querySelector(`[data-digit="${d}"]`).textContent = marks.has(d) ? d : '';
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Click handlers
// ─────────────────────────────────────────────────────────────────────────────

function onCellClick(e) {
  if (state.gameOver || state.paused) return;
  e.stopPropagation();

  const idx    = parseInt(e.currentTarget.dataset.idx);
  const cageId = PUZZLE.cageGrid[idx];

  if (e.shiftKey) {
    if (state.selectedCells.has(idx)) {
      state.selectedCells.delete(idx);
    } else {
      state.selectedCells.add(idx);
    }
  } else {
    state.selectedCells.clear();
    state.selectedCells.add(idx);
  }

  state.focusedCell  = idx;
  state.activeCageId = cageId;
  renderAll();
}

function onBadgeClick(e) {
  if (state.gameOver || state.paused) return;
  e.stopPropagation();

  const cageId = parseInt(e.currentTarget.dataset.cageId);

  if (e.shiftKey) {
    // Toggle cage in tracked set for cumulative sidebar sum.
    // Tracking is temporary — it clears when Shift is released.
    if (state.trackedCageIds.has(cageId)) {
      state.trackedCageIds.delete(cageId);
    } else {
      state.trackedCageIds.add(cageId);
    }
  } else {
    // Select all cells of this cage for input
    state.selectedCells.clear();
    PUZZLE.cages[cageId].cells.forEach(c => state.selectedCells.add(c));
  }

  state.activeCageId = cageId;
  state.focusedCell  = PUZZLE.cages[cageId].cells[0];
  renderAll();
}

// Click on game background (outside any cell) clears selection
document.getElementById('game-area').addEventListener('click', e => {
  if (!e.target.closest('.cell') && !e.target.closest('.cage-sum')) {
    state.selectedCells.clear();
    state.focusedCell  = null;
    state.activeCageId = null;
    renderAll();
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Keyboard
// ─────────────────────────────────────────────────────────────────────────────

document.addEventListener('keydown', e => {
  if (e.repeat) return;

  const key = e.key;

  // Escape — clear all active states
  if (key === 'Escape') {
    state.definitiveMode = false;
    state.selectedCells.clear();
    state.trackedCageIds.clear();
    state.activeCageId = null;
    state.focusedCell  = null;
    renderAll();
    return;
  }

  // Global shortcuts (always active)
  if (key === ' ')            { e.preventDefault(); togglePause(); return; }
  if (key.toLowerCase() === 'p') { togglePause(); return; }
  if (key.toLowerCase() === 'n') { showNewGameDialog(!state.gameOver); return; }
  if (key.toLowerCase() === 'c') { toggleCheater(); return; }

  if (state.gameOver || state.paused) return;

  if (key.toLowerCase() === 'd') { toggleDefinitive(); return; }

  if (state.selectedCells.size === 0) return;

  // Digit input
  const digit = parseInt(key);
  if (digit >= 1 && digit <= 9) {
    if (state.definitiveMode) {
      const conflicts = getConflictCells();
      state.selectedCells.forEach(ci => {
        if (!conflicts.has(ci)) placeDefinitive(ci, digit);
      });
    } else {
      state.selectedCells.forEach(ci => togglePencilMark(ci, digit));
    }
    renderAll();
    return;
  }

  // Clear definitives in all selected cells
  if (key === 'Backspace' || key === 'Delete' || key === '0') {
    state.selectedCells.forEach(ci => { state.definitive[ci] = 0; });
    renderAll();
  }
});

// Releasing Shift clears badge tracking (tracking is a temporary "held" state)
document.addEventListener('keyup', e => {
  if (e.key === 'Shift' && state.trackedCageIds.size > 0) {
    state.trackedCageIds.clear();
    renderAll();
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Pencil marks & definitives
// ─────────────────────────────────────────────────────────────────────────────

function togglePencilMark(idx, digit) {
  if (state.definitive[idx]) return;
  const marks = state.pencilMarks[idx];
  marks.has(digit) ? marks.delete(digit) : marks.add(digit);
}

function placeDefinitive(idx, digit) {
  state.definitive[idx] = digit;
  state.pencilMarks[idx].clear();
  peers(idx).forEach(p => state.pencilMarks[p].delete(digit));
}

function peers(idx) {
  const row = Math.floor(idx / 9);
  const col = idx % 9;
  const br  = Math.floor(row / 3) * 3;
  const bc  = Math.floor(col / 3) * 3;
  const set = new Set();
  for (let i = 0; i < 9; i++) { set.add(row * 9 + i); set.add(i * 9 + col); }
  for (let r = br; r < br + 3; r++)
    for (let c = bc; c < bc + 3; c++) set.add(r * 9 + c);
  PUZZLE.cages[PUZZLE.cageGrid[idx]].cells.forEach(c => set.add(c));
  set.delete(idx);
  return set;
}

// ─────────────────────────────────────────────────────────────────────────────
// Combination filtering — only peer definitives constrain combos.
// Pencil marks are player notes and must not be used as hard constraints.
// ─────────────────────────────────────────────────────────────────────────────

function allowedPerCell(cage) {
  return cage.cells.map(ci => {
    if (state.definitive[ci]) return new Set([state.definitive[ci]]);

    const forbidden = new Set();
    for (const p of peers(ci)) {
      if (state.definitive[p]) forbidden.add(state.definitive[p]);
    }

    const allowed = new Set();
    for (let d = 1; d <= 9; d++) {
      if (!forbidden.has(d)) allowed.add(d);
    }
    return allowed;
  });
}

function comboFits(cage, comboStr, cellAllowed) {
  const digits = comboStr.split('').map(Number);

  for (const ci of cage.cells) {
    if (state.definitive[ci] && !digits.includes(state.definitive[ci])) return false;
  }

  const used = new Uint8Array(10);

  function bt(cellIdx) {
    if (cellIdx === cage.cells.length) return true;
    for (const d of digits) {
      if (!used[d] && cellAllowed[cellIdx].has(d)) {
        used[d] = 1;
        if (bt(cellIdx + 1)) return true;
        used[d] = 0;
      }
    }
    return false;
  }

  return bt(0);
}

// ─────────────────────────────────────────────────────────────────────────────
// End game
// ─────────────────────────────────────────────────────────────────────────────

function endGame(won) {
  state.gameOver = true;
  clearInterval(state.timerInterval);
  clearTimeout(state.cheatTimer);
  document.getElementById(won ? 'overlay-win' : 'overlay-lose').removeAttribute('hidden');
}

function revealPuzzle() {
  document.getElementById('overlay-lose').setAttribute('hidden', '');
  state.revealed = true;
  renderAll();
}

// ─────────────────────────────────────────────────────────────────────────────
// Timer
// ─────────────────────────────────────────────────────────────────────────────

function startTimer() {
  clearInterval(state.timerInterval);
  state.timerInterval = setInterval(() => {
    if (state.paused) return;
    state.secondsLeft--;
    refreshTimerUI();
    if (state.secondsLeft <= 0) {
      clearInterval(state.timerInterval);
      endGame(false);
    }
  }, 1000);
}

function refreshTimerUI() {
  const m   = Math.floor(state.secondsLeft / 60);
  const s   = state.secondsLeft % 60;
  const pct = state.secondsLeft / TIMER_TOTAL;
  document.getElementById('timer-display').textContent =
    `${m}:${s.toString().padStart(2, '0')}`;
  const bar = document.getElementById('timer-bar');
  bar.style.width           = `${pct * 100}%`;
  bar.style.backgroundColor = pct > 0.5 ? '#22c55e' : pct > 0.25 ? '#f59e0b' : '#ef4444';
}

// ─────────────────────────────────────────────────────────────────────────────
// Mode toggles
// ─────────────────────────────────────────────────────────────────────────────

function toggleDefinitive() {
  state.definitiveMode = !state.definitiveMode;
  renderAll();
}

function togglePause() {
  if (state.gameOver) return;
  state.paused = !state.paused;
  document.getElementById('pause-shield').style.display = state.paused ? 'flex' : 'none';
  syncButtonStates();
}


function toggleCheater() {
  if (state.gameOver) return;
  if (state.cheating) {
    clearTimeout(state.cheatTimer);
    state.cheating = false;
    syncButtonStates();
    renderAll();
    return;
  }
  // Activate: increment counter, deduct 10 seconds
  state.cheatCount++;
  state.secondsLeft = Math.max(0, state.secondsLeft - 10);
  refreshTimerUI();
  renderCheatBadge();
  if (state.secondsLeft === 0) { endGame(false); return; }

  state.cheating   = true;
  state.cheatTimer = setTimeout(() => {
    state.cheating = false;
    syncButtonStates();
    renderAll();
  }, 4000);
  syncButtonStates();
  renderAll();
}

// gameActive = true  → show Cancel + Restart (mid-game)
// gameActive = false → hide them (first load, or after win/lose)
function showNewGameDialog(gameActive) {
  document.getElementById('difficulty-select').value = currentDifficulty;
  document.getElementById('btn-restart').style.display    = gameActive ? '' : 'none';
  document.getElementById('btn-cancel-new').style.display = gameActive ? '' : 'none';
  document.getElementById('overlay-new-game').removeAttribute('hidden');
}

// ─────────────────────────────────────────────────────────────────────────────
// Start / restart
// ─────────────────────────────────────────────────────────────────────────────

function startGame(nextIndex) {
  puzzleIndex = nextIndex;
  PUZZLE      = PUZZLES[puzzleIndex];
  markSeen(puzzleIndex);

  clearInterval(state.timerInterval);
  clearTimeout(state.cheatTimer);

  state.pencilMarks    = Array.from({ length: 81 }, () => new Set());
  state.definitive.fill(0);
  state.selectedCells.clear();
  state.trackedCageIds.clear();
  state.activeCageId   = null;
  state.focusedCell    = null;
  state.definitiveMode = false;
  state.secondsLeft    = TIMER_TOTAL;
  state.paused         = false;
  state.gameOver       = false;
  state.cheating       = false;
  state.revealed       = false;
  state.cheatCount     = 0;
  state.dimmedCombos   = new Map();

  document.getElementById('pause-shield').style.display = 'none';
  document.getElementById('overlay-win').setAttribute('hidden', '');
  document.getElementById('overlay-lose').setAttribute('hidden', '');
  document.getElementById('overlay-new-game').setAttribute('hidden', '');

  buildGrid();
  syncButtonStates();
  refreshTimerUI();
  renderAll();
  startTimer();
}

// ─────────────────────────────────────────────────────────────────────────────
// Sidebar
// ─────────────────────────────────────────────────────────────────────────────

function renderCheatBadge() {
  const el = document.getElementById('cheat-badge');
  if (state.cheatCount === 0) {
    el.setAttribute('hidden', '');
  } else {
    el.removeAttribute('hidden');
    document.getElementById('cheat-count').textContent = state.cheatCount;
  }
}

function renderSidebar() {
  renderCheatBadge();
  renderTrackedSection();
  renderActiveCage();
}

function renderTrackedSection() {
  const el = document.getElementById('tracked-section');
  if (state.trackedCageIds.size === 0) { el.innerHTML = ''; return; }

  const cages     = [...state.trackedCageIds].map(id => PUZZLE.cages[id]);
  const targetSum = cages.reduce((s, c) => s + c.sum, 0);
  let placedSum   = 0;
  for (const cage of cages)
    for (const ci of cage.cells)
      if (state.definitive[ci]) placedSum += state.definitive[ci];
  const remaining = targetSum - placedSum;

  let html = `<p class="tracked-heading">Tracked cages (${cages.length})</p>`;
  html += `
    <div class="cage-info-row">
      <span class="ci-label">Combined target</span>
      <span class="ci-val">${targetSum}</span>
    </div>
    <div class="cage-info-row">
      <span class="ci-label">Placed</span>
      <span class="ci-val">${placedSum || '—'}</span>
    </div>
    <div class="cage-info-row">
      <span class="ci-label">Still needed</span>
      <span class="ci-val${remaining < 0 ? ' impossible' : ''}">${remaining}</span>
    </div>`;
  el.innerHTML = html;
}

function renderActiveCage() {
  const infoEl   = document.getElementById('cage-info');
  const combosEl = document.getElementById('combinations-section');

  if (state.activeCageId === null) {
    infoEl.innerHTML   = state.trackedCageIds.size > 0
      ? ''
      : '<p class="cage-hint">Select a cell or cage</p>';
    combosEl.innerHTML = '';
    return;
  }

  const cage      = PUZZLE.cages[state.activeCageId];
  const size      = cage.cells.length;
  const allCombos = state.combinations.get(`${cage.sum},${size}`) || [];
  const ca        = allowedPerCell(cage);
  const validCombos = allCombos.filter(combo => comboFits(cage, combo, ca));

  const possible = new Set(validCombos.flatMap(c => c.split('').map(Number)));
  const impossible = [];
  for (let d = 1; d <= 9; d++) if (!possible.has(d)) impossible.push(d);

  let placedSum = 0;
  for (const ci of cage.cells)
    if (state.definitive[ci]) placedSum += state.definitive[ci];
  const remaining = cage.sum - placedSum;

  infoEl.innerHTML = `
    <div class="cage-info-row">
      <span class="ci-label">Target sum</span>
      <span class="ci-val">${cage.sum}</span>
    </div>
    <div class="cage-info-row">
      <span class="ci-label">Placed</span>
      <span class="ci-val">${placedSum || '—'}</span>
    </div>
    <div class="cage-info-row">
      <span class="ci-label">Still needed</span>
      <span class="ci-val${remaining < 0 ? ' impossible' : ''}">${remaining}</span>
    </div>
    <div class="cage-info-row">
      <span class="ci-label">Possible</span>
      <span class="ci-val digits">${[...possible].sort((a,b)=>a-b).join(' ') || '—'}</span>
    </div>
    <div class="cage-info-row">
      <span class="ci-label">Impossible</span>
      <span class="ci-val digits impossible">${impossible.join(' ') || '—'}</span>
    </div>`;

  if (!state.dimmedCombos.has(state.activeCageId))
    state.dimmedCombos.set(state.activeCageId, new Set());
  const dimmed = state.dimmedCombos.get(state.activeCageId);

  combosEl.innerHTML = '';
  if (validCombos.length === 0) {
    combosEl.innerHTML = '<p class="cage-hint">No valid combinations</p>';
    return;
  }

  const heading = document.createElement('p');
  heading.className   = 'combos-heading';
  heading.textContent = `Combinations (${validCombos.length})`;
  combosEl.appendChild(heading);

  const list = document.createElement('div');
  list.className = 'combo-list';
  for (const combo of validCombos) {
    const btn = document.createElement('button');
    btn.type        = 'button';
    btn.className   = 'combo-item';
    btn.textContent = combo.split('').join(' ');
    if (dimmed.has(combo)) btn.classList.add('dimmed');
    btn.addEventListener('click', () => {
      dimmed.has(combo) ? dimmed.delete(combo) : dimmed.add(combo);
      btn.classList.toggle('dimmed');
    });
    list.appendChild(btn);
  }
  combosEl.appendChild(list);
}

// ─────────────────────────────────────────────────────────────────────────────
// Button state sync
// ─────────────────────────────────────────────────────────────────────────────

function syncButtonStates() {
  document.getElementById('btn-definitive').classList.toggle('active', state.definitiveMode);
  document.getElementById('btn-pause').classList.toggle('active', state.paused);
  document.getElementById('btn-cheat').classList.toggle('active', state.cheating);
}

// ─────────────────────────────────────────────────────────────────────────────
// Button wiring
// ─────────────────────────────────────────────────────────────────────────────

function wireButtons() {
  document.getElementById('btn-definitive').addEventListener('click', toggleDefinitive);
  document.getElementById('btn-pause').addEventListener('click', togglePause);
  document.getElementById('btn-cheat').addEventListener('click', toggleCheater);
  document.getElementById('btn-new-game').addEventListener('click', () => showNewGameDialog(true));

  // New-game dialog
  document.getElementById('btn-start-game').addEventListener('click', async () => {
    const selected = parseInt(document.getElementById('difficulty-select').value);
    const btn      = document.getElementById('btn-start-game');
    if (selected !== currentDifficulty || PUZZLES.length === 0) {
      currentDifficulty = selected;
      localStorage.setItem(LS_DIFFICULTY, selected);
      btn.disabled    = true;
      btn.textContent = 'Loading…';
      await loadPuzzles(selected);
      btn.disabled    = false;
      btn.textContent = 'Start game';
    }
    document.getElementById('overlay-new-game').setAttribute('hidden', '');
    startGame(nextUnseenPuzzleIndex());
  });

  document.getElementById('btn-restart').addEventListener('click', () => {
    document.getElementById('overlay-new-game').setAttribute('hidden', '');
    startGame(puzzleIndex);
  });

  document.getElementById('btn-cancel-new').addEventListener('click', () =>
    document.getElementById('overlay-new-game').setAttribute('hidden', ''));

  // Win overlay → show start dialog (no cancel/restart, game is done)
  document.getElementById('btn-win-new').addEventListener('click', () => {
    document.getElementById('overlay-win').setAttribute('hidden', '');
    showNewGameDialog(false);
  });

  // Lose overlay
  document.getElementById('btn-lose-retry').addEventListener('click', () => startGame(puzzleIndex));
  document.getElementById('btn-lose-new').addEventListener('click', () => {
    document.getElementById('overlay-lose').setAttribute('hidden', '');
    showNewGameDialog(false);
  });
  document.getElementById('btn-lose-stop').addEventListener('click', revealPuzzle);
}

// ─────────────────────────────────────────────────────────────────────────────
// Init
// ─────────────────────────────────────────────────────────────────────────────

async function init() {
  await loadCombinations();
  wireButtons();
  // Restore last difficulty choice; default Level 3 (Medium)
  currentDifficulty = parseInt(localStorage.getItem(LS_DIFFICULTY) || '3');
  showNewGameDialog(false);
}

init();
