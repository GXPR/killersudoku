// ─────────────────────────────────────────────────────────────────────────────
// Rotation helper — generates a 90° clockwise rotation of any puzzle.
// Cage sums are invariant under rotation; only cell positions change.
// ─────────────────────────────────────────────────────────────────────────────

function rotatePuzzle90CW(puzzle) {
  const sol   = new Array(81);
  const cgrid = new Array(81);

  for (let old = 0; old < 81; old++) {
    const r      = Math.floor(old / 9);
    const c      = old % 9;
    // 90° CW: value at (r,c) moves to (c, 8-r)
    const newIdx = c * 9 + (8 - r);
    sol[newIdx]   = puzzle.solution[old];
    cgrid[newIdx] = puzzle.cageGrid[old];
  }

  // Rebuild cage cells from the rotated grid (sums stay the same)
  const cellsMap = new Map(puzzle.cages.map(cage => [cage.id, []]));
  for (let i = 0; i < 81; i++) cellsMap.get(cgrid[i]).push(i);

  const cages = puzzle.cages.map(cage => ({
    id:    cage.id,
    sum:   cage.sum,
    cells: cellsMap.get(cage.id).sort((a, b) => a - b),
  }));

  return { solution: sol, cageGrid: cgrid, cages };
}

// ─────────────────────────────────────────────────────────────────────────────
// Base puzzle
// ─────────────────────────────────────────────────────────────────────────────

const BASE_PUZZLE = {
  solution: [
    5,3,4, 6,7,8, 9,1,2,
    6,7,2, 1,9,5, 3,4,8,
    1,9,8, 3,4,2, 5,6,7,
    8,5,9, 7,6,1, 4,2,3,
    4,2,6, 8,5,3, 7,9,1,
    7,1,3, 9,2,4, 8,5,6,
    9,6,1, 5,3,7, 2,8,4,
    2,8,7, 4,1,9, 6,3,5,
    3,4,5, 2,8,6, 1,7,9
  ],
  cageGrid: [
     0, 0, 1, 2, 2, 2, 3, 4, 4,
     0, 1, 1, 5, 6, 6, 3, 3, 4,
     7, 8, 8, 5, 5, 6, 9,10,10,
     7, 7,11,12,12,13, 9, 9,14,
    15,16,11,17,12,13,18,18,14,
    15,16,19,17,17,13,20,18,14,
    21,16,19,22,22,23,20,24,24,
    21,25,19,26,22,23,20,27,24,
    21,25,25,26,26,23,20,27,27
  ],
  cages: [
    { id: 0,  sum: 14, cells: [0,1,9]       },
    { id: 1,  sum: 13, cells: [2,10,11]     },
    { id: 2,  sum: 21, cells: [3,4,5]       },
    { id: 3,  sum: 16, cells: [6,15,16]     },
    { id: 4,  sum: 11, cells: [7,8,17]      },
    { id: 5,  sum: 8,  cells: [12,21,22]    },
    { id: 6,  sum: 16, cells: [13,14,23]    },
    { id: 7,  sum: 14, cells: [18,27,28]    },
    { id: 8,  sum: 17, cells: [19,20]       },
    { id: 9,  sum: 11, cells: [24,33,34]    },
    { id: 10, sum: 13, cells: [25,26]       },
    { id: 11, sum: 15, cells: [29,38]       },
    { id: 12, sum: 18, cells: [30,31,40]    },
    { id: 13, sum: 8,  cells: [32,41,50]    },
    { id: 14, sum: 10, cells: [35,44,53]    },
    { id: 15, sum: 11, cells: [36,45]       },
    { id: 16, sum: 9,  cells: [37,46,55]    },
    { id: 17, sum: 19, cells: [39,48,49]    },
    { id: 18, sum: 21, cells: [42,43,52]    },
    { id: 19, sum: 11, cells: [47,56,65]    },
    { id: 20, sum: 17, cells: [51,60,69,78] },
    { id: 21, sum: 14, cells: [54,63,72]    },
    { id: 22, sum: 9,  cells: [57,58,67]    },
    { id: 23, sum: 22, cells: [59,68,77]    },
    { id: 24, sum: 17, cells: [61,62,71]    },
    { id: 25, sum: 17, cells: [64,73,74]    },
    { id: 26, sum: 14, cells: [66,75,76]    },
    { id: 27, sum: 19, cells: [70,79,80]    },
  ]
};

// ─────────────────────────────────────────────────────────────────────────────
// 4 puzzles: base orientation + 90° / 180° / 270° CW rotations
// ─────────────────────────────────────────────────────────────────────────────

const PUZZLES = (() => {
  const p0 = BASE_PUZZLE;
  const p1 = rotatePuzzle90CW(p0);
  const p2 = rotatePuzzle90CW(p1);
  const p3 = rotatePuzzle90CW(p2);
  return [p0, p1, p2, p3];
})();

// Active puzzle — updated by startGame() in game.js
let PUZZLE = PUZZLES[0];
