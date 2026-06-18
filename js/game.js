// Killer Sudoku — game logic

const TIMER_TOTAL = 20 * 60;

// 28 cage background colors — evenly-spaced hues, alternating lightness
const CAGE_COLORS = Array.from({ length: 28 }, (_, i) => {
  const hue = Math.round((i * 360) / 28);
  const lum = i % 2 === 0 ? 13 : 20;
  return `hsl(${hue}, 55%, ${lum}%)`;
});

let puzzleIndex = 0;

const state = {
  pencilMarks:    Array.from({ length: 81 }, () => new Set()),
  definitive:     new Array(81).fill(0),
  selectedCells:  new Set(),
  activeCageIds:  new Set(),
  focusedCell:    null,
  cageSelectMode: false,
  multiCageMode:  false,
  definitiveMode: false,
  secondsLeft:    TIMER_TOTAL,
  timerInterval:  null,
  paused:         false,
  blurred:        false,
  gameOver:       false,
  cheating:       false,
  cheatTimer:     null,
  combinations:   new Map(),
  dimmedCombos:   new Map(),
};

// ─── CSV Parser ──────────────────────────────────────────────────────────────

async function loadCombinations() {
  try {
    const res  = await fetch('inc/combinations.csv');
    const text = await res.text();
    state.combinations = parseCSV(text);
  } catch (e) {
    console.warn('combinations.csv not loaded', e);
  }
}

function parseCSV(text) {
  const map = new Map();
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

// ─── Grid Builder ────────────────────────────────────────────────────────────

function buildGrid() {
  const grid = document.getElementById('grid');
  grid.innerHTML = '';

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

    if (cageTopCell.get(cageId) === idx) {
      const badge = document.createElement('span');
      badge.className   = 'cage-sum';
      badge.textContent = cage.sum;
      cell.appendChild(badge);
    }

    const pmGrid = document.createElement('div');
    pmGrid.className = 'pencil-grid';
    for (let d = 1; d <= 9; d++) {
      const pm = document.createElement('span');
      pm.className     = 'pm';
      pm.dataset.digit = d;
      pmGrid.appendChild(pm);
    }
    cell.appendChild(pmGrid);

    const defSpan = document.createElement('span');
    defSpan.className = 'def-val';
    cell.appendChild(defSpan);

    cell.addEventListener('click', onCellClick);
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

// ─── Render ──────────────────────────────────────────────────────────────────

function renderAll() {
  for (let i = 0; i < 81; i++) renderCell(i);
  renderSidebar();
}

function renderCell(idx) {
  const cell   = document.querySelector(`.cell[data-idx="${idx}"]`);
  const defEl  = cell.querySelector('.def-val');
  const pmGrid = cell.querySelector('.pencil-grid');

  cell.classList.toggle('selected', state.selectedCells.has(idx));

  const hasDef = !!state.definitive[idx];

  if (state.cheating && !hasDef) {
    cell.classList.add('cheating');
    defEl.textContent    = PUZZLE.solution[idx];
    pmGrid.style.display = 'none';
    return;
  }
  cell.classList.remove('cheating');

  if (hasDef) {
    defEl.textContent    = state.definitive[idx];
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

// ─── Selection ───────────────────────────────────────────────────────────────

function onCellClick(e) {
  if (state.gameOver || state.paused) return;
  e.stopPropagation();

  const idx    = parseInt(e.currentTarget.dataset.idx);
  const cageId = PUZZLE.cageGrid[idx];

  // Shift+click: toggle individual cells regardless of mode
  if (e.shiftKey) {
    if (state.selectedCells.has(idx)) {
      state.selectedCells.delete(idx);
      const stillActive = PUZZLE.cages[cageId].cells.some(c => state.selectedCells.has(c));
      if (!stillActive) state.activeCageIds.delete(cageId);
    } else {
      state.selectedCells.add(idx);
      state.activeCageIds.add(cageId);
    }
    state.focusedCell = idx;
    renderAll();
    return;
  }

  if (state.cageSelectMode) {
    if (state.multiCageMode) {
      if (state.activeCageIds.has(cageId)) {
        state.activeCageIds.delete(cageId);
        PUZZLE.cages[cageId].cells.forEach(c => state.selectedCells.delete(c));
      } else {
        state.activeCageIds.add(cageId);
        PUZZLE.cages[cageId].cells.forEach(c => state.selectedCells.add(c));
      }
    } else {
      state.selectedCells.clear();
      state.activeCageIds.clear();
      state.activeCageIds.add(cageId);
      PUZZLE.cages[cageId].cells.forEach(c => state.selectedCells.add(c));
    }
  } else {
    // Single-cell mode: highlight just this cell; activeCage for sidebar
    if (!state.multiCageMode) {
      state.selectedCells.clear();
      state.activeCageIds.clear();
    }
    state.selectedCells.add(idx);
    state.activeCageIds.add(cageId);
  }

  state.focusedCell = idx;
  renderAll();
}

// ─── Keyboard ────────────────────────────────────────────────────────────────

document.addEventListener('keydown', e => {
  if (state.gameOver) return;

  switch (e.key.toLowerCase()) {
    case 'd':
      if (e.repeat) return;
      toggleDefinitive();
      return;
    case 's':
      if (e.repeat) return;
      state.cageSelectMode = !state.cageSelectMode;
      if (state.cageSelectMode && state.multiCageMode) state.definitiveMode = false;
      syncButtonStates();
      return;
    case 'm':
      if (e.repeat) return;
      state.multiCageMode = !state.multiCageMode;
      if (state.cageSelectMode && state.multiCageMode) state.definitiveMode = false;
      syncButtonStates();
      return;
    case 'n':
      if (e.repeat) return;
      toggleNewGameDialog();
      return;
    case 'p':
      if (e.repeat) return;
      togglePause();
      return;
    case 'c':
      if (e.repeat) return;
      toggleCheater();
      return;
    case ' ':
      e.preventDefault();
      toggleBlur();
      return;
  }

  if (state.paused || state.selectedCells.size === 0) return;

  const digit = parseInt(e.key);
  if (digit >= 1 && digit <= 9) {
    state.selectedCells.forEach(idx => {
      state.definitiveMode ? placeDefinitive(idx, digit) : togglePencilMark(idx, digit);
    });
    renderAll();
    return;
  }

  if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') {
    state.selectedCells.forEach(idx => { state.definitive[idx] = 0; });
    renderAll();
  }
});

// ─── Pencil & Definitive ─────────────────────────────────────────────────────

function togglePencilMark(idx, digit) {
  if (state.definitive[idx]) return;
  const marks = state.pencilMarks[idx];
  marks.has(digit) ? marks.delete(digit) : marks.add(digit);
}

function placeDefinitive(idx, digit) {
  state.definitive[idx] = digit;
  state.pencilMarks[idx].clear();
  peers(idx).forEach(p => state.pencilMarks[p].delete(digit));
  checkWin();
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

// ─── Combo Constraint Filtering ──────────────────────────────────────────────

// For each cell in a cage: set of digits that CAN be placed there
// based on (1) definitives in peer cells and (2) the cell's pencil marks
function allowedPerCell(cage) {
  return cage.cells.map(ci => {
    if (state.definitive[ci]) return new Set([state.definitive[ci]]);

    // Forbidden from peers with definitives placed
    const forbidden = new Set();
    for (const p of peers(ci)) {
      if (state.definitive[p]) forbidden.add(state.definitive[p]);
    }

    const marks = state.pencilMarks[ci];
    if (marks.size > 0) {
      // Pencil marks constrain: only marked digits (minus forbidden) are allowed
      return new Set([...marks].filter(d => !forbidden.has(d)));
    }
    // No marks yet: any non-forbidden digit is allowed
    const allowed = new Set();
    for (let d = 1; d <= 9; d++) if (!forbidden.has(d)) allowed.add(d);
    return allowed;
  });
}

// Backtracking check: can the digits in comboStr be validly assigned to cage cells?
function comboFits(cage, comboStr, cellAllowed) {
  const digits = comboStr.split('').map(Number);

  // All definitives placed in cage cells must appear in this combo
  for (const ci of cage.cells) {
    if (state.definitive[ci] && !digits.includes(state.definitive[ci])) return false;
  }

  // Try to assign each combo digit to exactly one cage cell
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

// ─── Win Check ───────────────────────────────────────────────────────────────

function checkWin() {
  for (let i = 0; i < 81; i++)
    if (state.definitive[i] !== PUZZLE.solution[i]) return;
  endGame(true);
}

function endGame(won) {
  state.gameOver = true;
  clearInterval(state.timerInterval);
  clearTimeout(state.cheatTimer);
  document.getElementById(won ? 'overlay-win' : 'overlay-lose').removeAttribute('hidden');
}

// ─── Timer ───────────────────────────────────────────────────────────────────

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

// ─── Mode Toggles ────────────────────────────────────────────────────────────

function toggleDefinitive() {
  if (state.cageSelectMode && state.multiCageMode) return;
  state.definitiveMode = !state.definitiveMode;
  syncButtonStates();
}

function togglePause() {
  if (state.gameOver) return;
  state.paused = !state.paused;
  document.getElementById('pause-shield').style.display = state.paused ? 'flex' : 'none';
  syncButtonStates();
}

function toggleBlur() {
  state.blurred = !state.blurred;
  document.getElementById('gamezone').classList.toggle('blurred', state.blurred);
}

function toggleCheater() {
  if (state.gameOver) return;
  if (state.cheating) {
    // Cancel cheat early
    clearTimeout(state.cheatTimer);
    state.cheating = false;
    for (let i = 0; i < 81; i++) renderCell(i);
    return;
  }
  state.cheating = true;
  for (let i = 0; i < 81; i++) renderCell(i);
  state.cheatTimer = setTimeout(() => {
    state.cheating = false;
    for (let i = 0; i < 81; i++) renderCell(i);
  }, 4000);
}

function toggleNewGameDialog() {
  const overlay = document.getElementById('overlay-new-game');
  if (overlay.hasAttribute('hidden')) {
    overlay.removeAttribute('hidden');
  } else {
    overlay.setAttribute('hidden', '');
  }
}

// ─── New / Reset Game ────────────────────────────────────────────────────────

function newGame(nextPuzzle) {
  if (nextPuzzle) {
    puzzleIndex = (puzzleIndex + 1) % PUZZLES.length;
    PUZZLE = PUZZLES[puzzleIndex];
  }

  clearInterval(state.timerInterval);
  clearTimeout(state.cheatTimer);
  state.pencilMarks    = Array.from({ length: 81 }, () => new Set());
  state.definitive.fill(0);
  state.selectedCells.clear();
  state.activeCageIds.clear();
  state.focusedCell    = null;
  state.cageSelectMode = false;
  state.multiCageMode  = false;
  state.definitiveMode = false;
  state.secondsLeft    = TIMER_TOTAL;
  state.paused         = false;
  state.blurred        = false;
  state.gameOver       = false;
  state.cheating       = false;
  state.dimmedCombos   = new Map();

  document.getElementById('pause-shield').style.display = 'none';
  document.getElementById('overlay-win').setAttribute('hidden', '');
  document.getElementById('overlay-lose').setAttribute('hidden', '');
  document.getElementById('overlay-new-game').setAttribute('hidden', '');
  document.getElementById('gamezone').classList.remove('blurred');

  if (nextPuzzle) buildGrid();
  syncButtonStates();
  refreshTimerUI();
  renderAll();
  startTimer();
}

// ─── Sidebar ─────────────────────────────────────────────────────────────────

function renderSidebar() {
  const infoEl   = document.getElementById('cage-info');
  const combosEl = document.getElementById('combinations-section');

  if (state.activeCageIds.size === 0) {
    infoEl.innerHTML   = '<p class="cage-hint">Select a cell or cage</p>';
    combosEl.innerHTML = '';
    return;
  }

  const cageIds   = [...state.activeCageIds];
  const cages     = cageIds.map(id => PUZZLE.cages[id]);
  const targetSum = cages.reduce((s, c) => s + c.sum, 0);
  const totalCells = cages.reduce((s, c) => s + c.cells.length, 0);

  let placedSum = 0;
  for (const cage of cages)
    for (const ci of cage.cells)
      if (state.definitive[ci]) placedSum += state.definitive[ci];

  const remaining = targetSum - placedSum;

  let infoHTML = `
    <div class="cage-info-row">
      <span class="ci-label">Target sum</span>
      <span class="ci-val">${targetSum}</span>
    </div>`;

  if (cageIds.length > 1) {
    infoHTML += `
    <div class="cage-info-row">
      <span class="ci-label">Selected cages</span>
      <span class="ci-val">${cageIds.length} (${totalCells} cells)</span>
    </div>`;
  }

  infoHTML += `
    <div class="cage-info-row">
      <span class="ci-label">Placed</span>
      <span class="ci-val">${placedSum || '—'}</span>
    </div>
    <div class="cage-info-row">
      <span class="ci-label">Still needed</span>
      <span class="ci-val${remaining < 0 ? ' impossible' : ''}">${remaining}</span>
    </div>`;

  // Compute valid combos once — used for both Possible/Impossible and the list
  let validCombos = [];
  if (cageIds.length === 1) {
    const cage      = cages[0];
    const size      = cage.cells.length;
    const allCombos = state.combinations.get(`${cage.sum},${size}`) || [];
    const ca        = allowedPerCell(cage);
    validCombos     = allCombos.filter(combo => comboFits(cage, combo, ca));

    const possible = new Set(validCombos.flatMap(c => c.split('').map(Number)));
    const impossible = [];
    for (let d = 1; d <= 9; d++) if (!possible.has(d)) impossible.push(d);

    infoHTML += `
    <div class="cage-info-row">
      <span class="ci-label">Possible</span>
      <span class="ci-val digits">${[...possible].sort((a,b)=>a-b).join(' ') || '—'}</span>
    </div>
    <div class="cage-info-row">
      <span class="ci-label">Impossible</span>
      <span class="ci-val digits impossible">${impossible.join(' ') || '—'}</span>
    </div>`;
  }

  infoEl.innerHTML = infoHTML;

  // Combinations — only for single cage selection
  combosEl.innerHTML = '';
  if (cageIds.length !== 1) {
    if (cageIds.length > 1)
      combosEl.innerHTML = '<p class="cage-hint">Select a single cage for combinations</p>';
    return;
  }

  const cageId = cageIds[0];

  if (!state.dimmedCombos.has(cageId)) state.dimmedCombos.set(cageId, new Set());
  const dimmed = state.dimmedCombos.get(cageId);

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

// ─── Button States ────────────────────────────────────────────────────────────

function syncButtonStates() {
  const smBothActive = state.cageSelectMode && state.multiCageMode;
  const btnD = document.getElementById('btn-definitive');
  btnD.classList.toggle('active', state.definitiveMode);
  btnD.disabled = smBothActive;
  btnD.title    = smBothActive ? 'D is unavailable while both S and M are active' : '';

  document.getElementById('btn-cage-select').classList.toggle('active', state.cageSelectMode);
  document.getElementById('btn-multi-cage').classList.toggle('active', state.multiCageMode);
  document.getElementById('btn-pause').classList.toggle('active', state.paused);
}

// ─── Button Wiring ────────────────────────────────────────────────────────────

function wireButtons() {
  document.getElementById('btn-definitive').addEventListener('click', toggleDefinitive);

  document.getElementById('btn-cage-select').addEventListener('click', () => {
    state.cageSelectMode = !state.cageSelectMode;
    if (state.cageSelectMode && state.multiCageMode) state.definitiveMode = false;
    syncButtonStates();
  });

  document.getElementById('btn-multi-cage').addEventListener('click', () => {
    state.multiCageMode = !state.multiCageMode;
    if (state.cageSelectMode && state.multiCageMode) state.definitiveMode = false;
    syncButtonStates();
  });

  document.getElementById('btn-new-game').addEventListener('click', toggleNewGameDialog);
  document.getElementById('btn-pause').addEventListener('click', togglePause);
  document.getElementById('btn-cheat').addEventListener('click', toggleCheater);

  document.getElementById('btn-win-new').addEventListener('click', () => newGame(false));
  document.getElementById('btn-lose-new').addEventListener('click', () => newGame(false));
  document.getElementById('btn-restart').addEventListener('click', () => newGame(false));
  document.getElementById('btn-new-puzzle').addEventListener('click', () => newGame(true));
  document.getElementById('btn-cancel-new').addEventListener('click', () =>
    document.getElementById('overlay-new-game').setAttribute('hidden', ''));

  document.getElementById('game-area').addEventListener('click', e => {
    if (!e.target.closest('.cell')) {
      state.selectedCells.clear();
      state.activeCageIds.clear();
      state.focusedCell = null;
      renderAll();
    }
  });
}

// ─── Init ────────────────────────────────────────────────────────────────────

async function init() {
  await loadCombinations();
  buildGrid();
  wireButtons();
  refreshTimerUI();
  startTimer();
  renderAll();
}

init();
