/* Scarf Trick: a sample cartridge for Hocus Pocket, written against the console shim.

   The rabbit runs and the scarf follows. Every star ties two more silks to the
   scarf and puts points in the pot. Diving into the hat banks the pot and pulls
   the scarf back in. Touching the curtain or the scarf loses the pot and one of
   three lives.

   It is small on purpose, to be read and changed. Whole numbers only, one
   random generator and one clock (60 ticks a second): the same file runs in
   the browser and, compiled by tools/jsc, on the console, and a replay of the
   same buttons gives the same frames on both. */
(function () {
  "use strict";
  if (typeof HOCUS !== "function" || typeof SCARF_TRICK_ASSETS === "undefined") return;
  const A = SCARF_TRICK_ASSETS, C = A.C;

  const FW = 38, FH = 26, CELLS = 988;      // the stage in cells; CELLS is FW times FH
  const CELL = 8, OX = 8, OY = 24;          // a cell is 8 pixels, and the stage starts inside the curtain
  const RING = 1024;                        // the scarf's ring of positions, more than the stage has cells
  const START_RATE = 8, TOP_RATE = 3;       // ticks per step at the start and at full speed. Try 12, or 5.
  const LIVES = 3;
  const SAVE_S = 83, SAVE_T = 84;           // "ST", the mark at the head of the save
  const TITLE = 0, PLAY = 1, KNOT = 2, OVER = 3;

  /* The console's HOW TO PLAY screen: at most 52 columns, and * marks a heading. */
  const MANUAL = [
    "*SCARF TRICK",
    "THE RABBIT RUNS. THE SCARF FOLLOWS.",
    "*CONTROLS",
    "D-PAD      STEER THE RABBIT",
    "START OR A BEGIN THE SHOW",
    "*THE TRICK",
    "A STAR TIES TWO MORE SILKS ON AND FILLS THE POT.",
    "EACH STAR IN A ROW IS WORTH TEN MORE THAN THE LAST.",
    "DIVE INTO THE HAT TO BANK THE POT.",
    "HIT THE CURTAIN OR THE SCARF AND THE POT IS GONE.",
    "THREE OF THOSE AND THE CURTAIN FALLS."
  ];

  /* Sounds, a row a note: ticks after the row before, channel, hertz, length in ticks, volume, envelope. */
  const BEGIN = [[0, 0, 392, 4, 120, 1], [4, 0, 523, 4, 120, 1], [4, 0, 659, 8, 130, 1]];
  const TADA = [[0, 0, 523, 5, 150, 1], [5, 0, 659, 5, 150, 1], [5, 0, 784, 5, 150, 1], [5, 1, 1047, 14, 170, 1]];
  const OOPS = [[0, 3, 180, 14, 170, 1], [0, 2, 220, 8, 150, 1], [8, 2, 165, 8, 150, 1], [8, 2, 110, 16, 150, 1]];

  function loadPalette(g) {
    for (let i = 0; i < A.pal.length; i += 4) g.palSet(A.pal[i], A.pal[i + 1], A.pal[i + 2], A.pal[i + 3]);
  }

  /* The card on the menu, 46 by 40: the hat, and the scarf rising out of it. */
  function drawCover(g, w, h, tick) {
    loadPalette(g);
    g.clear(C.INK);
    g.rect(0, 0, w, 5, C.CURTAIN);
    for (let x = 2; x < w; x += 6) g.vline(x, 0, 5, C.FOLD);
    const beat = (tick >> 3) & 7, lift = beat < 4 ? beat : 7 - beat;
    g.blit(A.silks[2], 23, 22 - lift, false);
    g.blit(A.silks[1], 27, 15 - lift, false);
    g.blit(A.silks[0], 21, 9 - lift, false);
    g.blit(A.rabbit, 13, 5 - lift + 2, false);
    g.blit(A.hat, 19, 30, false);
    g.blit(A.star, 4, 12 + lift, false);
    g.blit(A.star, 35, 24 - lift, false);
  }

  /* The panel under the emulator's screen. */
  function manualHTML() {
    return '<section><h2 class="sec-title">Scarf Trick</h2><pre>' +
      'The rabbit runs. The scarf follows.\n\n' +
      'D-pad       steer the rabbit\n' +
      'Start or A  begin the show\n\n' +
      'A star ties two more silks on and fills the pot.\n' +
      'Each star in a row is worth ten more than the last.\n' +
      'Dive into the hat to bank the pot.\n' +
      'Hit the curtain or the scarf and the pot is gone.\n' +
      'Three of those and the curtain falls.</pre></section>';
  }

  ROM.register({
    id: "scarf-trick",
    title: "SCARF TRICK",
    tagline: "The rabbit runs, the scarf follows",
    blurb: "Tie stars into the scarf to fill the pot, then dive into the hat to bank it. Touch the curtain or your own scarf and the pot is gone.",
    status: "playable",
    base: "games/scarf-trick/",
    buttons: { a: "START" },
    cover: HOCUS.cover(drawCover),
    manual: manualHTML,

    create: function (api) {
      const con = HOCUS(api), gfx = con.gfx, snd = con.snd, fx = con.fx, rng = con.rng;
      const S = { mode: TITLE, t: 0, score: 0, pot: 0, best: 0, lives: LIVES, stars: 0, row: 0, banks: 0,
        len: 0, head: 0, grow: 0, dx: 1, dy: 0, qx: 0, qy: 0, nq: 0, rate: START_RATE, stepT: START_RATE, wait: 0,
        starX: -1, starY: -1, hatX: -1, hatY: -1, popT: 0, popN: 0, popX: 0, popY: 0, sparkT: 0, sparkX: 0, sparkY: 0 };
      const SX = new Uint8Array(RING), SY = new Uint8Array(RING);   // where each silk is, oldest first round the ring
      const GRID = new Uint8Array(CELLS);                           // 1 where the scarf lies
      const TURNS = new Int8Array(4);                               // up to two pressed turns, dx then dy, oldest first
      const DIG = new Int32Array(22);

      /* The save is 256 bytes the console keeps for this cartridge: a mark, then the best score. */
      const SAVE = con.save.read();
      if (SAVE[0] !== SAVE_S || SAVE[1] !== SAVE_T) { SAVE[0] = SAVE_S; SAVE[1] = SAVE_T; SAVE[2] = 0; SAVE[3] = 0; SAVE[4] = 0; SAVE[5] = 0; }
      S.best = SAVE[2] | (SAVE[3] << 8) | (SAVE[4] << 16) | (SAVE[5] << 24);

      loadPalette(gfx);
      rng.seed(20261201);

      function free(x, y) {
        return GRID[y * FW + x] === 0 && !(x === S.hatX && y === S.hatY) && !(x === S.starX && y === S.starY);
      }
      /* A free cell, by up to 400 tries. On a stage that full the last try stands. */
      function placeStar() {
        let x = 0, y = 0, n = 0;
        do { x = rng.range(FW); y = rng.range(FH); n++; } while (n < 400 && !free(x, y));
        S.starX = x; S.starY = y;
      }
      /* The same for the hat, and at least eight steps from the rabbit. */
      function placeHat() {
        const rx = SX[S.head], ry = SY[S.head];
        let x = 0, y = 0, n = 0;
        do { x = rng.range(FW); y = rng.range(FH); n++; } while (n < 400 && (!free(x, y) || fx.abs(x - rx) + fx.abs(y - ry) < 8));
        S.hatX = x; S.hatY = y;
      }
      /* A new scarf: the rabbit alone at a cell, with two silks to come. */
      function scarfAt(x, y) {
        GRID.fill(0);
        S.head = 0; SX[0] = x; SY[0] = y; GRID[y * FW + x] = 1;
        S.len = 1; S.grow = 2; S.pot = 0; S.row = 0; S.qx = 0; S.qy = 0; S.nq = 0;
      }
      /* A pressed turn waits for the next step. Two can wait, so a quick double turn
         between steps is not lost. A turn must be a quarter turn from the one before it. */
      function queueTurn(qx, qy) {
        const px = S.nq > 0 ? TURNS[S.nq * 2 - 2] : S.dx, py = S.nq > 0 ? TURNS[S.nq * 2 - 1] : S.dy;
        if (S.nq < 2 && qx * px + qy * py === 0) { TURNS[S.nq * 2] = qx; TURNS[S.nq * 2 + 1] = qy; S.nq++; }
      }
      function newShow() {
        S.score = 0; S.lives = LIVES; S.stars = 0; S.banks = 0; S.rate = START_RATE; S.stepT = START_RATE;
        S.dx = 1; S.dy = 0; S.hatX = -1; S.hatY = -1; S.starX = -1; S.starY = -1;
        scarfAt(6, FH >> 1);
        placeHat(); placeStar();
        S.mode = PLAY;
        snd.seq(BEGIN);
      }
      function knot() {
        S.lives--; S.pot = 0; S.row = 0; S.mode = KNOT; S.wait = 70;
        snd.seq(OOPS);
      }
      function curtain() {
        S.mode = OVER;
        if (S.score > S.best) {
          S.best = S.score;
          SAVE[2] = S.best & 255; SAVE[3] = (S.best >> 8) & 255; SAVE[4] = (S.best >> 16) & 255; SAVE[5] = (S.best >> 24) & 255;
          con.save.write(SAVE);
        }
      }
      /* Into the hat: the pot is banked, the scarf comes out again where the hat stood, and the hat moves. */
      function bank() {
        const x = S.hatX, y = S.hatY;
        if (S.pot > 0) { S.banks++; snd.seq(TADA); S.popN = S.pot; S.popT = 48; S.popX = fx.clamp(OX + x * CELL + 4, 28, 292); S.popY = fx.clamp(OY + y * CELL, 40, 232); }
        S.score += S.pot;
        scarfAt(x, y);
        placeHat();
      }
      function eat() {
        S.stars++; S.row++; S.pot += 10 * S.row; S.grow += 2;
        S.rate = fx.clamp(START_RATE - (S.stars >> 2), TOP_RATE, START_RATE);
        snd.note(0, 520 + 40 * fx.clamp(S.row, 0, 12), 5, 130, 1);
        S.sparkT = 12; S.sparkX = OX + S.starX * CELL + 4; S.sparkY = OY + S.starY * CELL + 4;
        placeStar();
      }
      /* One step of the rabbit. The tail moves out first, so the rabbit may follow it closely. */
      function step() {
        if (S.nq > 0) {
          S.dx = TURNS[0]; S.dy = TURNS[1]; TURNS[0] = TURNS[2]; TURNS[1] = TURNS[3]; S.nq--; S.qx = 0; S.qy = 0;
        } else if (S.qx !== 0 || S.qy !== 0) { S.dx = S.qx; S.dy = S.qy; S.qx = 0; S.qy = 0; }
        const nx = SX[S.head] + S.dx, ny = SY[S.head] + S.dy;
        if (nx < 0 || nx >= FW || ny < 0 || ny >= FH) { knot(); return; }
        if (nx === S.hatX && ny === S.hatY) { bank(); return; }
        if (S.grow > 0) S.grow--;
        else {
          const tail = (S.head - S.len + 1) & (RING - 1);
          GRID[SY[tail] * FW + SX[tail]] = 0;
          S.len--;
        }
        if (GRID[ny * FW + nx] !== 0) { knot(); return; }
        S.head = (S.head + 1) & (RING - 1);
        SX[S.head] = nx; SY[S.head] = ny; GRID[ny * FW + nx] = 1; S.len++;
        if (nx === S.starX && ny === S.starY) eat();
      }

      function update() {                         // exactly once per tick
        S.t++;
        const start = con.input.take("start");
        const a = con.input.take("a");
        const up = con.input.take("up"), down = con.input.take("down");      // taken every tick, so no press
        const left = con.input.take("left"), right = con.input.take("right"); // waits on a title or a knot
        if (S.popT > 0) S.popT--;
        if (S.sparkT > 0) S.sparkT--;
        if (S.mode === TITLE || S.mode === OVER) {
          if (start || a) newShow();
        } else if (S.mode === KNOT) {
          S.wait--;
          if (S.wait <= 0) {
            if (S.lives <= 0) curtain();
            else { S.dx = 1; S.dy = 0; S.hatX = -1; S.starX = -1; scarfAt(6, FH >> 1); placeHat(); placeStar(); S.mode = PLAY; }
          }
        } else {
          if (up) queueTurn(0, -1);
          if (down) queueTurn(0, 1);
          if (left) queueTurn(-1, 0);
          if (right) queueTurn(1, 0);
          /* With nothing pressed, a held pad still turns: a quarter turn, so the other axis is read. */
          if (S.nq > 0) { S.qx = 0; S.qy = 0; }
          else if (S.dx !== 0) {
            if (con.input.held.up) { S.qx = 0; S.qy = -1; }
            else if (con.input.held.down) { S.qx = 0; S.qy = 1; }
          } else {
            if (con.input.held.left) { S.qx = -1; S.qy = 0; }
            else if (con.input.held.right) { S.qx = 1; S.qy = 0; }
          }
          S.stepT--;
          if (S.stepT <= 0) { S.stepT = S.rate; step(); }
        }
        snd.tick();                               // once per update, always
      }

      function drawStage() {
        gfx.clear(C.INK);
        gfx.rect(0, 16, 320, 8, C.CURTAIN); gfx.rect(0, 232, 320, 8, C.CURTAIN);
        gfx.rect(0, 24, 8, 208, C.CURTAIN); gfx.rect(312, 24, 8, 208, C.CURTAIN);
        for (let x = 4; x < 320; x += 8) { gfx.vline(x, 16, 8, C.FOLD); gfx.vline(x, 232, 8, C.FOLD); }
        for (let y = 28; y < 232; y += 8) { gfx.hline(0, y, 8, C.FOLD); gfx.hline(312, y, 8, C.FOLD); }
        gfx.rect(OX, OY, FW * CELL, FH * CELL, C.FLOOR);
        for (let r = 0; r < FH; r += 2) gfx.rect(OX, OY + r * CELL, FW * CELL, CELL, C.FLOOR2);
        gfx.text("SCORE " + S.score, 8, 4, C.WHITE, 1);
        for (let i = 0; i < LIVES; i++) gfx.rect(104 + i * 8, 5, 5, 5, i < S.lives ? C.BAND : C.FOLD);
        gfx.textC("POT " + S.pot, 172, 4, S.pot > 0 ? C.GOLD : C.DIM, 1);
        gfx.textR("BEST " + S.best, 312, 4, C.DIM, 1);
      }
      function drawShow() {
        const hx = OX + S.hatX * CELL, hy = OY + S.hatY * CELL;
        gfx.blit(A.star, OX + S.starX * CELL, OY + S.starY * CELL, false);
        if (S.pot > 0 && (S.t & 16) !== 0) gfx.frame(hx - 3, hy - 2, 14, 12, C.GOLD);
        gfx.blit(A.hat, hx, hy, false);
        if (S.mode === KNOT && (S.wait & 4) === 0) return;        // the scarf blinks while it is knotted
        for (let i = S.len - 1; i >= 1; i--) {                    // tail first, so the rabbit is on top
          const k = (S.head - i) & (RING - 1);
          gfx.blit(A.silks[((i - 1) >> 1) % 6], OX + SX[k] * CELL, OY + SY[k] * CELL, false);
        }
        gfx.blit(A.rabbit, OX + SX[S.head] * CELL, OY + SY[S.head] * CELL, S.dx < 0);
        if (S.sparkT > 0) {                                       // the star just taken, as four rays
          const r = 14 - S.sparkT;
          gfx.hline(S.sparkX - r - 2, S.sparkY, 3, C.GOLD); gfx.hline(S.sparkX + r, S.sparkY, 3, C.GOLD);
          gfx.vline(S.sparkX, S.sparkY - r - 2, 3, C.GOLD); gfx.vline(S.sparkX, S.sparkY + r, 3, C.GOLD);
        }
        if (S.popT > 0) gfx.textC("+" + S.popN, S.popX, S.popY - 12 - ((48 - S.popT) >> 2), (S.popT & 4) !== 0 || S.popT > 16 ? C.GOLD : C.WHITE, 1);
      }
      function drawCard(lines) {
        gfx.rect(36, 72, 248, 26 + lines * 12, C.INK);
        gfx.frame(36, 72, 248, 26 + lines * 12, C.GOLD);
      }
      function draw() {                           // once per frame: reads the state, never changes it
        drawStage();
        if (S.mode === TITLE) {
          drawCard(6);
          gfx.textC("SCARF TRICK", 160, 82, C.GOLD, 3);
          gfx.textC("THE RABBIT RUNS. THE SCARF FOLLOWS.", 160, 114, C.WHITE, 1);
          gfx.textC("STARS FILL THE POT. THE HAT BANKS IT.", 160, 126, C.DIM, 1);
          if ((S.t & 32) === 0) gfx.textC("PRESS START", 160, 146, C.WHITE, 1);
        } else {
          drawShow();
          if (S.mode === KNOT) gfx.textC(S.lives > 0 ? "KNOTTED!" : "LAST KNOT!", 160, 30, C.WHITE, 2);
          if (S.mode === OVER) {
            drawCard(6);
            gfx.textC("CURTAIN", 160, 82, C.BAND, 3);
            gfx.textC("SCORE " + S.score, 160, 114, C.WHITE, 1);
            gfx.textC(S.score > 0 && S.score === S.best ? "THE BEST SHOW YET" : "BEST " + S.best, 160, 126, C.GOLD, 1);
            if ((S.t & 32) === 0) gfx.textC("PRESS START", 160, 146, C.WHITE, 1);
          }
        }
        gfx.present();
      }

      /* What a replay hashes each tick: everything that decides what happens next. */
      function stateDigest() {
        DIG[0] = S.mode; DIG[1] = S.t; DIG[2] = S.score; DIG[3] = S.pot; DIG[4] = S.best; DIG[5] = S.lives; DIG[6] = S.stars;
        DIG[7] = S.row; DIG[8] = S.len; DIG[9] = S.head; DIG[10] = S.grow; DIG[11] = S.dx; DIG[12] = S.dy; DIG[13] = S.rate;
        DIG[14] = S.stepT; DIG[15] = S.starX; DIG[16] = S.starY; DIG[17] = S.hatX; DIG[18] = S.hatY;
        DIG[19] = SX[S.head] | (SY[S.head] << 8);
        DIG[20] = S.nq | (TURNS[0] << 8) | (TURNS[1] << 12) | (TURNS[2] << 16) | (TURNS[3] << 20);
        DIG[21] = S.popT | (S.popN << 8) | (S.sparkT << 24);
        return DIG;
      }
      function stats() { return { score: S.score, best: S.best, stars: S.stars, banks: S.banks, lives: S.lives }; }

      return HOCUS.run({
        update: update, draw: draw,
        setMuted: function (m) { snd.setMuted(m); },
        destroy: function () { con.teardown(); },
        gesture: function () { snd.poke(); },
        /* For the game's player (games/scarf-trick/bot.js, through tools/tape.js). The compiler drops it. */
        __bot: function () {
          return { mode: S.mode, x: SX[S.head], y: SY[S.head], dx: S.dx, dy: S.dy, len: S.len, pot: S.pot, lives: S.lives,
            starX: S.starX, starY: S.starY, hatX: S.hatX, hatY: S.hatY, grid: GRID, fw: FW, fh: FH };
        }
      }, stateDigest, stats);
    }
  });
})();
