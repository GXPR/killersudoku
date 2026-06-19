# Killer Sudoku

A browser-based Killer Sudoku game with 6,000 pre-generated puzzles across four difficulty levels. No installation required — plays entirely in the browser and works on GitHub Pages.

---

## What is Killer Sudoku?

Killer Sudoku is a variant of classic Sudoku. The rules are mostly the same, but with one key difference: instead of given numbers in cells, the grid is divided into **cages** — groups of connected cells marked with a target sum.

**The rules:**

1. Fill every cell with a digit from 1 to 9.
2. Each digit must appear exactly once in every row, column, and 3×3 box — just like regular Sudoku.
3. The digits within each cage must add up to the cage's target sum (shown in the top-left corner of the cage).
4. No digit may repeat within a cage.

You never get any starting numbers. Everything must be deduced from the cage sums alone.

---

## Difficulty levels

| Level | Name | Cage sizes | Feel |
|---|---|---|---|
| 1 | Starter | Mostly 2–3 cells | Very constrained, few combinations to consider |
| 2 | Easy | 2–4 cells | Moderate |
| 3 | Medium | 2–5 cells, balanced | Challenging |
| 4 | Hard | Mostly 4–5 cells | Many combinations, harder deduction |

Each level has a pool of **1,500 unique puzzles**. The game tracks which puzzles you have already played (per level, per browser) so you never see the same puzzle twice. After completing all 1,500 the pool resets silently.

---

## How to play

### Starting a game

When you open the game a **New game** dialog appears. Choose a difficulty level from the dropdown and click **Start game**.

### Entering numbers

There are two input modes, toggled with the **D** key or the **Definitive move** button:

- **Pencil mark mode** (default) — digits you enter appear as small candidate notes in the cell. Use these to track possibilities.
- **Definitive mode** — digits you enter are placed as final answers.

**Selecting cells:**
- Click a cell to select it.
- Hold **Shift** and click to select multiple cells at once.
- Press a digit (1–9) to enter it in all selected cells.
- Press **Backspace**, **Delete**, or **0** to clear definitives from selected cells.
- Press **Escape** to deselect everything.

**Selecting a cage:**
- Click the small sum badge in the top-left corner of a cage to select all its cells at once.
- Hold **Shift** and click a cage badge to **track** it — tracked cages are highlighted and their combined sum is shown in the sidebar.

### Sidebar

The sidebar provides solving aids updated in real time:

- **Timer** — counts down from 20 minutes. The bar changes colour as time runs low.
- **Tracked cages** — when one or more cage badges are shift-clicked, this section shows the combined target sum, how much has been placed, and how much is still needed.
- **Cage info** — for the currently active cage: target sum, placed digits, remaining sum, which digits are still possible, and which are already impossible.
- **Combinations** — all valid digit combinations for the active cage, filtered by what is already placed in the grid. Click a combination to dim it (cross it off your mental list).

### Winning and losing

- **Win** — fill every cell correctly before the timer runs out. A win screen appears.
- **Lose** — the timer reaches zero. A lose screen appears with three options:
  - **Try again** — restart the same puzzle from scratch.
  - **New puzzle** — open the new game dialog to pick a difficulty and start fresh.
  - **Stop** — dismiss the overlay and see the full solution revealed on the board. Wrong cells are highlighted in red with the correct answer shown alongside; empty cells show the answer in grey.

---

## Keyboard shortcuts

| Key | Action |
|---|---|
| **1–9** | Enter digit in selected cell(s) |
| **0 / Backspace / Delete** | Clear definitive from selected cell(s) |
| **D** | Toggle Definitive move mode |
| **P** or **Space** | Pause / resume |
| **N** | Open New game dialog |
| **C** | Toggle Cheat mode (see below) |
| **Shift + click** cell | Add cell to selection |
| **Shift + click** cage badge | Track / untrack cage |
| **Escape** | Clear selection and active cage |

---

## Cheat mode

Pressing **C** briefly reveals the correct answer in every unfilled cell (shown for 4 seconds). Each use:

- Adds **1** to the cheat counter shown in the sidebar.
- Deducts **10 seconds** from the timer immediately. If the timer reaches zero, the game ends.

Press **C** again to dismiss the cheat preview early (no extra penalty).

---

## Running locally

The game is a static site with no build step. Simply open `index.html` in a browser, or serve the folder with any local web server (required for the `fetch` calls to load puzzle and combination data):

```bash
# Python 3
python -m http.server 8080

# Node.js (npx)
npx serve .
```

Then open `http://localhost:8080` in your browser.

### Regenerating puzzles

Puzzle files are pre-generated and committed to the repository. To regenerate them (requires Node.js):

```bash
node scripts/generate-puzzles.js
```

This overwrites `inc/puzzles-1.json` through `inc/puzzles-4.json` with fresh sets of 1,500 puzzles per difficulty level.

---

## Project structure

```
killersudoku/
├── index.html              # Single-page app shell and overlays
├── css/
│   └── style.css           # All styles
├── js/
│   ├── puzzle.js           # Puzzle pool management, localStorage tracking
│   └── game.js             # Game engine: state, rendering, input, timer
├── inc/
│   ├── combinations.csv    # Valid digit combinations by cage sum and size
│   ├── puzzles-1.json      # 1,500 Starter puzzles
│   ├── puzzles-2.json      # 1,500 Easy puzzles
│   ├── puzzles-3.json      # 1,500 Medium puzzles
│   └── puzzles-4.json      # 1,500 Hard puzzles
└── scripts/
    └── generate-puzzles.js # Offline puzzle generator (Node.js)
```
