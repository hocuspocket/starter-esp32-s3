/* Encore: Curtain Call again, with a chain bonus and a new shape for every wall. A cartridge for Hocus Pocket.
   Built on games/curtain-call/, which stays as it was written. */
(function () {
  "use strict";
  if (typeof HOCUS !== "function" || typeof ENCORE_ASSETS === "undefined") return;
  const A = ENCORE_ASSETS, C = A.C;

  const COLS = 12, ROWS = 6, NB = 72;         // the wall: 12 silks across, 6 rows
  const BX0 = 16, BY0 = 32, CW = 24, CH = 10; // the wall's top left, and one cell
  const LEFT = 16, RIGHT = 304, CEIL = 22;    // the walls of the stage
  const PY = 222, HALF = 20;                  // the wand's row, and half its length
  const NS = 12;                              // sparks that can fly at once
  const TITLE = 0, PLAY = 1, OVER = 2;
  const SAVE_M = 69, SAVE_G = 78;             // "EN", the mark at the head of the save

  const BASE = [C.ROW0, C.ROW1, C.ROW2, C.ROW3, C.ROW4, C.ROW5];
  const LIGHT = [C.ROW0 + 1, C.ROW1 + 1, C.ROW2 + 1, C.ROW3 + 1, C.ROW4 + 1, C.ROW5 + 1];
  const DARK = [C.ROW0 + 2, C.ROW1 + 2, C.ROW2 + 2, C.ROW3 + 2, C.ROW4 + 2, C.ROW5 + 2];
  const PITCH = [1047, 880, 784, 659, 523, 392];  // the higher the silk, the higher the note

  const MANUAL = [
    "*ENCORE",
    "BRING DOWN THE WALL OF SILKS WITH THE SPARK.",
    "*CONTROLS",
    "LEFT, RIGHT  MOVE THE WAND",
    "B            HOLD TO MOVE THE WAND FASTER",
    "A OR START   LAUNCH THE SPARK, AND BEGIN",
    "*THE RULES",
    "THE WAND SENDS THE SPARK BACK UP. WHERE IT HITS",
    "THE WAND SETS THE ANGLE. MISS IT AND A LIFE GOES.",
    "THREE LIVES. EVERY SILK DOWN SPEEDS THE SPARK.",
    "SILKS BROKEN BEFORE THE SPARK COMES BACK TO THE",
    "WAND MAKE A CHAIN: THE SECOND SCORES DOUBLE, THE",
    "THIRD TRIPLE, AND SO ON UP TO FIVE TIMES.",
    "CLEAR THE WALL AND A NEW ONE DROPS, IN A NEW SHAPE."
  ];

  /* A sound is rows of: ticks after the row before, channel, hertz, length in ticks, volume, envelope. */
  const WALL = [[0, 1, 300, 3, 90, 1]];
  const WAND = [[0, 0, 220, 4, 130, 1], [0, 3, 400, 3, 70, 1]];
  const LOST = [[0, 2, 220, 14, 160, 1], [8, 2, 165, 14, 160, 1], [16, 2, 110, 24, 160, 1]];
  const CLEAR = [[0, 0, 523, 5, 120, 1], [5, 0, 659, 5, 120, 1], [10, 0, 784, 5, 120, 1], [15, 0, 1047, 14, 120, 1]];

  function loadPalette(g) {
    for (let i = 0; i < A.pal.length; i += 4) g.palSet(A.pal[i], A.pal[i + 1], A.pal[i + 2], A.pal[i + 3]);
  }

  /* The 46 by 40 card on the menu. It sets its own colours on every call. */
  function drawCover(g, w, h, tick) {
    loadPalette(g);
    g.clear(C.INK);
    g.rect(0, 0, 4, h, C.CURT);
    g.rect(w - 4, 0, 4, h, C.CURT);
    g.vline(1, 0, h, C.FOLD);
    g.vline(w - 3, 0, h, C.FOLD);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        const x = 6 + c * 9, y = 5 + r * 6;
        g.rect(x, y, 8, 5, BASE[r * 2]);
        g.hline(x, y, 8, LIGHT[r * 2]);
        g.hline(x, y + 4, 8, DARK[r * 2]);
      }
    }
    const t = (tick >> 1) % 24;
    const by = 20 + (t < 12 ? t : 24 - t);
    g.blit(A.orb, 10 + (by >> 1), by, false);
    g.rect(14, 35, 18, 2, C.WHITE);
    g.rect(12, 35, 2, 2, C.GOLD);
    g.rect(32, 35, 2, 2, C.GOLD);
  }

  ROM.register({
    id: "encore",
    title: "ENCORE",
    tagline: "Chain the silks, wall after wall",
    blurb: "A spark bounces off your wand and brings down a wall of silks. Every silk makes it faster, and silks broken in one flight score more. Three lives.",
    status: "prototype",
    base: "games/encore/",
    buttons: { a: "LAUNCH", b: "FAST" },
    cover: HOCUS.cover(drawCover),
    manual: function () { return '<section><h2 class="sec-title">Encore</h2><pre>Left and right move the wand. Hold B to move it faster.\nA or Start launches the spark.\nBring down every silk. The spark speeds up with each one.\nSilks broken before the spark comes back to the wand make a chain:\nthe second scores double, the third triple, up to five times.\nEvery new wall has a new shape.\nThree lives. Where the spark meets the wand sets its angle.</pre></section>'; },

    create: function (api) {
      const con = HOCUS(api), gfx = con.gfx, snd = con.snd, fx = con.fx, rng = con.rng, input = con.input, save = con.save;

      /* Everything that decides what happens next lives here, in the wall and in the pool. */
      const S = {
        mode: TITLE, t: 0, px: 160 * fx.ONE, bx: 160 * fx.ONE, by: (PY - 5) * fx.ONE, dx: 3, dir: -1, serve: 1,
        score: 0, lives: 3, level: 1, cleared: 0, left: NB, best: 0, shows: 0, total: 0, lost: 0, rounds: 0, chain: 0
      };
      const wall = new Uint8Array(NB);
      const sparks = [];
      for (let i = 0; i < NS; i++) sparks.push({ alive: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, c: 0 });
      const DIG = new Int32Array(24 + NB + NS * 6);

      /* The save: a mark, then the best score in two bytes. */
      const SAVE = save.read();
      if (SAVE[0] !== SAVE_M || SAVE[1] !== SAVE_G) { SAVE[0] = SAVE_M; SAVE[1] = SAVE_G; SAVE[2] = 0; SAVE[3] = 0; }
      S.best = SAVE[2] | (SAVE[3] << 8);

      loadPalette(gfx);
      rng.seed(4242);
      fillWall();

      /* Each wall has a shape, in turn: a proscenium arch, a checkerboard, a pyramid, the full wall. */
      function inShape(r, c) {
        const k = S.level % 4;
        if (k === 1) return r < 3 || c < 4 || c > 7;
        if (k === 2) return ((r + c) & 1) === 0;
        if (k === 3) return fx.abs(c * 2 - 11) <= r * 2 + 1;
        return true;
      }
      function fillWall() {
        S.left = 0;
        for (let r = 0; r < ROWS; r++) {
          for (let c = 0; c < COLS; c++) {
            const on = inShape(r, c);
            wall[r * COLS + c] = on ? 1 : 0;
            if (on) S.left++;
          }
        }
      }
      function speed() { return 340 + fx.clamp(S.cleared * 10, 0, 560); }

      /* The spark waits on the wand, and flies off to the left or the right. */
      function serveBall() {
        const r = rng.range(2);
        S.serve = 1; S.dir = -1; S.bx = S.px; S.by = (PY - 5) * fx.ONE; S.chain = 0;
        S.dx = r === 0 ? -3 : 3;
      }
      function begin() {
        S.mode = PLAY; S.score = 0; S.lives = 3; S.level = 1; S.cleared = 0; S.shows++;
        S.px = 160 * fx.ONE;
        for (let i = 0; i < NS; i++) sparks[i].alive = false;
        fillWall();
        serveBall();
      }
      function end() {
        S.mode = OVER; S.rounds++;
        if (S.score > S.best) {
          S.best = S.score;
          SAVE[2] = S.best & 255; SAVE[3] = (S.best >> 8) & 255;
          save.write(SAVE);
        }
      }

      /* The silk under a pixel, or -1. */
      function brickAt(x, y) {
        if (y < BY0 || y >= BY0 + ROWS * CH || x < BX0 || x >= BX0 + COLS * CW) return -1;
        for (let r = 0; r < ROWS; r++) {
          const ty = BY0 + r * CH;
          if (y >= ty && y < ty + CH) {
            for (let c = 0; c < COLS; c++) {
              const tx = BX0 + c * CW;
              if (x >= tx && x < tx + CW) return wall[r * COLS + c] !== 0 ? r * COLS + c : -1;
            }
          }
        }
        return -1;
      }
      function puff(i) {
        const r = fx.div(i, COLS) >> 8;      // the row of silk number i
        const c = i - r * COLS;
        let made = 0;
        for (let k = 0; k < NS; k++) {
          const s = sparks[k];
          if (!s.alive && made < 3) {
            const vx = (rng.range(5) - 2) * 40, vy = -(rng.range(3) * 60 + 100);
            s.alive = true; s.x = (BX0 + c * CW + 12) * fx.ONE; s.y = (BY0 + r * CH + 5) * fx.ONE;
            s.vx = vx; s.vy = vy; s.life = 22 + rng.range(8); s.c = LIGHT[r];
            made++;
          }
        }
      }
      function kill(i) {
        const r = fx.div(i, COLS) >> 8;
        wall[i] = 0; S.left--; S.cleared++; S.total++;
        if (S.chain < 5) S.chain++;                // silks in one flight of the spark: a chain
        S.score += (ROWS - r) * 10 * S.chain;
        puff(i);
        snd.note(0, (PITCH[r] * (7 + S.chain)) >> 3, 5, 120, 1);
        if (S.left === 0) {
          S.level++;
          fillWall();
          serveBall();
          snd.seq(CLEAR);
        }
      }
      /* Test the four corners of the spark against the wall. 1 if it broke a silk. */
      function hitBrick(px, py) {
        const x = px >> 8, y = py >> 8;
        let i = brickAt(x - 2, y - 2);
        if (i < 0) i = brickAt(x + 1, y - 2);
        if (i < 0) i = brickAt(x - 2, y + 1);
        if (i < 0) i = brickAt(x + 1, y + 1);
        if (i < 0) return 0;
        kill(i);
        return 1;
      }

      function moveBall() {
        const sp = speed();
        const vx = (S.dx * sp) >> 4, vy = S.dir * sp;
        let nx = S.bx + vx;
        const xp = nx >> 8;
        if (xp - 2 < LEFT) { nx = (LEFT + 2) * fx.ONE; S.dx = fx.abs(S.dx); snd.seq(WALL); }
        else if (xp + 2 > RIGHT) { nx = (RIGHT - 2) * fx.ONE; S.dx = -fx.abs(S.dx); snd.seq(WALL); }
        if (hitBrick(nx, S.by) !== 0) S.dx = -S.dx;
        else S.bx = nx;
        if (S.serve !== 0) return;
        let ny = S.by + vy;
        if ((ny >> 8) - 2 < CEIL) { ny = (CEIL + 2) * fx.ONE; S.dir = 1; snd.seq(WALL); }
        if (hitBrick(S.bx, ny) !== 0) S.dir = -S.dir;
        else S.by = ny;
        if (S.serve !== 0) return;
        const yb = (S.by >> 8) + 2;
        if (S.dir > 0 && yb >= PY && yb <= PY + 6 && fx.abs(S.bx - S.px) <= (HALF + 2) * fx.ONE) {
          let d = (S.bx - S.px) >> 9;               // half the pixels off the middle
          d = fx.clamp(d, -12, 12);
          if (d > -2 && d < 2) d = d < 0 ? -2 : 2;
          S.dx = d; S.dir = -1; S.chain = 0;
          S.by = (PY - 3) * fx.ONE;
          snd.seq(WAND);
        } else if ((S.by >> 8) > 244) {
          S.lives--; S.lost++;
          snd.seq(LOST);
          if (S.lives <= 0) end(); else serveBall();
        }
      }

      function update() {                          // exactly once a tick, 60 a second
        S.t++;
        const start = input.take("start");
        const a = input.take("a");
        if (S.mode !== PLAY) {
          if (start || a) begin();
        } else {
          const step = input.held.b ? 6 * fx.ONE : 4 * fx.ONE;
          if (input.held.left) S.px -= step;
          if (input.held.right) S.px += step;
          S.px = fx.clamp(S.px, (LEFT + HALF) * fx.ONE, (RIGHT - HALF) * fx.ONE);
          if (S.serve !== 0) {
            S.bx = S.px; S.by = (PY - 5) * fx.ONE;
            if (start || a) S.serve = 0;
          } else {
            moveBall();
          }
        }
        for (let i = 0; i < NS; i++) {
          const s = sparks[i];
          if (s.alive) {
            s.x += s.vx; s.y += s.vy; s.vy += 10; s.life--;
            if (s.life <= 0) s.alive = false;
          }
        }
        snd.tick();                                // once an update, always
      }

      function drawWall() {
        for (let r = 0; r < ROWS; r++) {
          for (let c = 0; c < COLS; c++) {
            if (wall[r * COLS + c] !== 0) {
              const x = BX0 + c * CW + 1, y = BY0 + r * CH + 1;
              gfx.rect(x, y, CW - 2, CH - 2, BASE[r]);
              gfx.hline(x, y, CW - 2, LIGHT[r]);
              gfx.hline(x, y + CH - 3, CW - 2, DARK[r]);
              gfx.pixel(x + 2, y + 2, C.WHITE);
            }
          }
        }
      }

      function draw() {                            // once a frame: reads the state, changes nothing
        gfx.clear(C.INK);
        /* the stage: a lit floor, and a curtain down each side */
        gfx.rect(LEFT, 150, RIGHT - LEFT, 90, C.SHADOW);
        gfx.rect(LEFT + 40, 190, RIGHT - LEFT - 80, 50, C.SPOT);
        gfx.rect(0, 0, LEFT - 2, 240, C.CURT);
        gfx.rect(RIGHT + 2, 0, 320 - RIGHT - 2, 240, C.CURT);
        for (let x = 2; x < LEFT - 2; x += 4) { gfx.vline(x, 0, 240, C.FOLD); gfx.vline(RIGHT + 2 + x, 0, 240, C.FOLD); }
        gfx.rect(LEFT - 2, 0, 2, 240, C.GOLD2);
        gfx.rect(RIGHT, 0, 2, 240, C.GOLD2);
        /* the top bar: score, level, lives */
        gfx.rect(LEFT, 0, RIGHT - LEFT, CEIL - 1, C.SHADOW);
        gfx.hline(LEFT, CEIL - 1, RIGHT - LEFT, C.GOLD);
        gfx.text("SCORE " + S.score, 22, 7, C.WHITE, 1);
        gfx.textC("BEST " + S.best, 160, 7, C.DIM, 1);
        gfx.textR("LEVEL " + S.level, 262, 7, C.GOLD, 1);
        for (let i = 0; i < 3; i++) if (i < S.lives) gfx.blit(A.orb, 276 + i * 8, 11, false);
        drawWall();
        if (S.mode === PLAY && S.chain >= 2) gfx.textC("CHAIN X" + S.chain, 160, 140, C.GOLD, 1);
        for (let i = 0; i < NS; i++) if (sparks[i].alive) gfx.rect(sparks[i].x >> 8, sparks[i].y >> 8, 2, 2, sparks[i].c);
        /* the wand */
        const wx = (S.px >> 8) - HALF;
        gfx.rect(wx, PY, HALF * 2, 4, C.WHITE);
        gfx.hline(wx, PY + 3, HALF * 2, C.DIM);
        gfx.rect(wx, PY, 5, 4, C.GOLD);
        gfx.rect(wx + HALF * 2 - 5, PY, 5, 4, C.GOLD);
        gfx.blit(A.orb, S.bx >> 8, S.by >> 8, false);

        if (S.mode === TITLE) {
          gfx.rect(40, 112, 240, 72, C.INK);
          gfx.frame(40, 112, 240, 72, C.GOLD2);
          gfx.textC("ENCORE", 160, 122, C.GOLD, 3);
          gfx.textC("LEFT RIGHT MOVE   A LAUNCHES", 160, 152, C.WHITE, 1);
          if ((S.t & 32) === 0) gfx.textC("PRESS START", 160, 168, C.GOLD, 1);
        }
        if (S.mode === OVER) {
          gfx.rect(40, 104, 240, 80, C.INK);
          gfx.frame(40, 104, 240, 80, C.RED);
          gfx.textC("CURTAIN DOWN", 160, 114, C.RED, 3);
          gfx.textC("SCORE " + S.score, 160, 144, C.WHITE, 1);
          gfx.textC("BEST " + S.best, 160, 156, C.DIM, 1);
          if ((S.t & 32) === 0) gfx.textC("PRESS START", 160, 170, C.GOLD, 1);
        }
        gfx.present();
      }

      /* What a replay hashes each tick: everything that decides what happens next. */
      function stateDigest() {
        DIG[0] = S.mode; DIG[1] = S.t; DIG[2] = S.px; DIG[3] = S.bx; DIG[4] = S.by; DIG[5] = S.dx; DIG[6] = S.dir;
        DIG[7] = S.serve; DIG[8] = S.score; DIG[9] = S.lives; DIG[10] = S.level; DIG[11] = S.cleared; DIG[12] = S.left;
        DIG[13] = S.best; DIG[14] = S.shows; DIG[15] = S.total; DIG[16] = S.lost; DIG[17] = S.rounds; DIG[18] = S.chain;
        for (let i = 0; i < NB; i++) DIG[24 + i] = wall[i];
        for (let i = 0; i < NS; i++) {
          const s = sparks[i], o = 24 + NB + i * 6;
          DIG[o] = s.alive ? 1 : 0; DIG[o + 1] = s.x; DIG[o + 2] = s.y; DIG[o + 3] = s.vx; DIG[o + 4] = s.vy; DIG[o + 5] = s.life;
        }
        return DIG;
      }
      /* Counted over the whole recording: a score starts again with every game. */
      function stats() { return { shows: S.shows, total: S.total, lost: S.lost, rounds: S.rounds, best: S.best }; }

      return HOCUS.run({
        update: update, draw: draw,
        setMuted: function (m) { snd.setMuted(m); },
        destroy: function () { con.teardown(); },
        gesture: function () { snd.poke(); }
      }, stateDigest, stats);
    }
  });
})();
