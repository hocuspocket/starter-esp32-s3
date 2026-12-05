# The Spellbook

This file is written for AI agents. It is the whole machine in one place: what the console is, the language a game is written in, the calls a game can make, the commands that build and prove it, and the ways it goes wrong. `AGENTS.md` sends you here. You can write a game from this file alone.

The code in it was compiled and replayed in both forms before it was written down, the compiler's messages are quoted from the compiler, and `npm test` rebuilds the sample game in section 4 from this file on every run.

**The one idea.** A game is one JavaScript file. It runs in the browser as it is, and `tools/jsc` compiles the same file to C for the console. A recording of button presses, the tape, is played through both, and they must agree on every tick, in state and in picture. That is why a game is written in a small and strict part of JavaScript: whole numbers, one clock, one random generator, and no browser.

## 1. Rules that do not bend

1. Work in `games/<id>/` and add one id to `hocus.json`. Edit no other file by hand. Section 3 has the list.
2. Whole numbers only. No `/`, no `Math`, no decimal point. Section 7.
3. `update()` changes the game and runs exactly once a tick. `draw()` reads the game and changes nothing. Section 9.
4. Time is ticks that you count. Chance is `rng`. There is no clock and no `Math.random`.
5. Everything that decides what happens next goes in the digest. Section 9.
6. Set every colour you draw with. Section 10.
7. After every change to `game.js` or `assets.js`, run `npm run jsc -- <id>`. Before you say the game works, run `npm test`, all of it, and read what it prints.
8. Look at your game. `node tools/shot.js <id>` writes pictures of it. The tests prove the game is the same everywhere. Only a picture shows whether it is right.
9. Say what made it. Your model's name goes in `made_with`. Section 15.

## 2. The machine

| | |
|---|---|
| Screen | 320 by 240 pixels, (0, 0) at the top left. Each pixel is an index into a palette of 256 colours |
| Clock | 60 ticks a second. `update()` once a tick, `draw()` once a shown frame |
| Buttons | ten: `up down left right a b c d start select` |
| Sound | four chip channels (0 and 1 pulse, 2 triangle, 3 noise) and one music stream |
| Save | 256 bytes for each game, kept when the power goes |
| Numbers | 32-bit whole numbers. Positions are 24.8 fixed point: 256 is one pixel |
| Text | one 5 by 7 font: capitals, digits, space and `. , : / - ! + ' ?` and the pound sign. A character is 6 pixels wide at scale 1 |
| Menu | the console's own. It shows each game's card, title, tagline and blurb, and holds six games |

The player leaves a game with the console's Home (Escape in the browser, Start with Select on the device). A game never sees Home and never draws a way out.

## 3. Where things are, and what you may change

| Path | What it is | You |
|---|---|---|
| `games/<id>/cart.json` | the game's card: id, title, tagline, who and what made it | write |
| `games/<id>/assets.js` | the palette, the sprites, the tables | write |
| `games/<id>/game.js` | the game | write |
| `games/<id>/bot.js` | a player that records the tape, for a game that random buttons cannot play (section 11) | write, when the game needs one |
| `games/<id>/tape.json` | the recording of button presses | make with `tools/tape.js` |
| `games/<id>/golden.json` | what the recording must produce | make with `tools/replay.js --write` |
| `hocus.json` | the list of games, in menu order | add your id to `carts` |
| `firmware/cartridges/<id>/` | your game as C | made by `npm run jsc`. Commit it, never edit it |
| `games/cart-list.js`, `firmware/cartridges/cart_list.h`, `cart_list.cmake` | the lists the builds read | made by `npm run carts`. Never edit them |
| `CREDITS.md`, `README.md` | who made what, and the front page | add your game |
| `runtime/`, `firmware/console/`, `firmware/main/`, `tools/`, `index.html`, `docs/`, `spellbook/` | the console, the tools and the documents | leave alone |
| `LICENSE`, `NOTICE`, `LICENSES/`, `TRADEMARKS.md`, `CONTRIBUTING.md` | the licences, the rule for the name, and how a change is sent | leave alone |
| `games/scarf-trick/`, `games/curtain-call/`, `games/encore/` | three complete games. Read them. An AI agent wrote Curtain Call from this document alone, as a test of it; Encore is Curtain Call changed later, so compare the two to see a game grow | leave alone unless asked |
| `shots/` | pictures from `tools/shot.js`. Git ignores the folder | look at them |
| `clips/` | videos, GIFs and posters from `tools/clip.js`. Git ignores the folder | post them |

So a new game is three files you write (four with a player) and three you change by hand: `hocus.json`, `CREDITS.md` and `README.md`. Everything else that changes is written by a tool.

A game makes do with the console as it is. If the console has no call for something, draw it from the calls there are (section 13 has a line and a filled circle). Adding a call to the console is a different job with its own checks (`tools/jsc/README.md`, "Adding a console call"). Do it only when asked.

For the same rules written for people, see `docs/STANDARD.md` (where things are), `docs/CONSOLE-SPEC.md` (the contract), `docs/CARTRIDGE-API.md` and `tools/jsc/README.md` (the compiler).

## 4. A complete small game

Three files. Copy them, rename `my-game`, `MY_GAME_ASSETS` and the titles, and reshape the game. The code in this document is under MIT-0, which asks for nothing, so a game that began as a copy of it has no conditions on it. The id is lower case words joined by dashes, and it is also the folder's name. The assets' global is the id in capitals with underscores, then `_ASSETS`: `star-catcher` gives `STAR_CATCHER_ASSETS`.

`games/my-game/cart.json`

```json
{
  "id": "my-game",
  "title": "MY GAME",
  "tagline": "Catch the stars in the hat",
  "by": ["your name or handle"],
  "made_with": ["the model and the tool that wrote it"],
  "console_spec": 1
}
```

`title` and `tagline` must equal the ones `game.js` registers, letter for letter.

`games/my-game/assets.js`

```js
/* My Game's assets: the palette and the sprites. One global, and nothing registered. */
var MY_GAME_ASSETS = (function () {
  "use strict";

  /* The game's colours, at palette indices 64 to 70. Index 0 is see-through
     in sprites, and 240 and up belong to the console's menu. */
  var C = { INK: 64, SKY: 65, GOLD: 66, AMBER: 67, WHITE: 68, RED: 69, DIM: 70 };

  /* index, red, green, blue */
  var pal = Uint8Array.from([
    64, 8, 8, 20,         65, 22, 26, 60,       66, 255, 216, 102,    67, 200, 140, 30,
    68, 240, 244, 250,    69, 230, 60, 70,      70, 110, 120, 160
  ]);

  /* A sprite from rows of characters. key maps a character to a palette index,
     and any other character is index 0. (ax, ay) is the pixel of the sprite
     that lands on the position a blit is given. */
  function spr(rows, key, ax, ay) {
    var h = rows.length, w = rows[0].length, data = new Uint8Array(w * h);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) data[y * w + x] = key[rows[y].charAt(x)] || 0;
    return { w: w, h: h, ax: ax, ay: ay, data: data };
  }

  var star = spr([
    "...G...",
    "..GGG..",
    "GGGGGGG",
    ".GGgGG.",
    ".Gg.gG.",
    "gg...gg"
  ], { G: C.GOLD, g: C.AMBER }, 3, 3);

  var hat = spr([
    "W..........W",
    "WWWWWWWWWWWW",
    ".WRRRRRRRRW.",
    ".WWWWWWWWWW.",
    "..WWWWWWWW.."
  ], { W: C.WHITE, R: C.RED }, 6, 0);

  return { C: C, pal: pal, star: star, hat: hat };
})();
if (typeof module !== "undefined") module.exports = MY_GAME_ASSETS;
```

`games/my-game/game.js`

```js
/* My Game: catch the falling stars in the hat. A cartridge for Hocus Pocket. */
(function () {
  "use strict";
  if (typeof HOCUS !== "function" || typeof MY_GAME_ASSETS === "undefined") return;
  const A = MY_GAME_ASSETS, C = A.C;

  const N = 6;                              // how many stars can fall at once
  const FLOOR = 220;                        // the hat's row, in pixels
  const TITLE = 0, PLAY = 1, OVER = 2;
  const SAVE_M = 77, SAVE_G = 71;           // "MG", the mark at the head of the save

  /* The console's HOW TO PLAY screen: at most 52 columns, capitals, and * marks a heading. */
  const MANUAL = [
    "*MY GAME",
    "CATCH THE FALLING STARS IN THE HAT.",
    "*CONTROLS",
    "LEFT, RIGHT  MOVE THE HAT",
    "B            HOLD TO MOVE FASTER",
    "START OR A   BEGIN",
    "*THE RULES",
    "EVERY STAR CAUGHT IS A POINT. THREE MISSED ENDS IT."
  ];

  /* A sound is rows of: ticks after the row before, channel, hertz, length in ticks, volume, envelope. */
  const CATCH = [[0, 0, 660, 4, 120, 1], [4, 0, 880, 6, 120, 1]];
  const MISS = [[0, 3, 200, 10, 150, 1], [0, 2, 110, 12, 140, 1]];

  function loadPalette(g) {
    for (let i = 0; i < A.pal.length; i += 4) g.palSet(A.pal[i], A.pal[i + 1], A.pal[i + 2], A.pal[i + 3]);
  }

  /* The 46 by 40 card on the menu. It sets its own colours on every call. */
  function drawCover(g, w, h, tick) {
    loadPalette(g);
    g.clear(C.SKY);
    g.blit(A.star, 12, 8 + ((tick >> 3) & 7), false);
    g.blit(A.star, 34, 14 + ((tick >> 2) & 7), false);
    g.blit(A.hat, w >> 1, 32, false);
  }

  ROM.register({
    id: "my-game",
    title: "MY GAME",
    tagline: "Catch the stars in the hat",
    blurb: "Stars fall faster the longer you last. Catch them in the hat. Miss three and the show is over.",
    status: "prototype",
    base: "games/my-game/",
    buttons: { a: "START", b: "FAST" },
    cover: HOCUS.cover(drawCover),
    manual: function () { return '<section><h2 class="sec-title">My Game</h2><pre>Left and right move the hat. Hold B to move faster.\nCatch the stars. Three missed ends it.</pre></section>'; },

    create: function (api) {
      const con = HOCUS(api), gfx = con.gfx, snd = con.snd, fx = con.fx, rng = con.rng, input = con.input, save = con.save;

      /* Everything that decides what happens next lives here and in the pool. */
      const S = { mode: TITLE, t: 0, x: 160 * fx.ONE, score: 0, missed: 0, best: 0, wait: 0, shows: 0, caught: 0 };
      const stars = [];
      for (let i = 0; i < N; i++) stars.push({ alive: false, x: 0, y: 0, vy: 0 });
      const DIG = new Int32Array(9 + N * 4);

      /* The save: a mark, then the best score in two bytes. */
      const SAVE = save.read();
      if (SAVE[0] !== SAVE_M || SAVE[1] !== SAVE_G) { SAVE[0] = SAVE_M; SAVE[1] = SAVE_G; SAVE[2] = 0; SAVE[3] = 0; }
      S.best = SAVE[2] | (SAVE[3] << 8);

      loadPalette(gfx);
      rng.seed(1234);

      function begin() {
        S.mode = PLAY; S.score = 0; S.missed = 0; S.wait = 30; S.x = 160 * fx.ONE; S.shows++;
        for (let i = 0; i < N; i++) stars[i].alive = false;
      }
      function drop() {
        for (let i = 0; i < N; i++) {
          const s = stars[i];
          if (!s.alive) {
            s.alive = true; s.x = (16 + rng.range(288)) * fx.ONE; s.y = 20 * fx.ONE;
            s.vy = fx.ONE + fx.clamp(S.score * 8, 0, 2 * fx.ONE);
            return;
          }
        }
      }
      function end() {
        S.mode = OVER;
        if (S.score > S.best) {
          S.best = S.score;
          SAVE[2] = S.best & 255; SAVE[3] = (S.best >> 8) & 255;
          save.write(SAVE);
        }
      }
      function fall(s) {
        s.y += s.vy;
        if ((s.y >> 8) < FLOOR) return;
        s.alive = false;
        if (fx.abs(s.x - S.x) < 10 * fx.ONE) { S.score++; S.caught++; snd.seq(CATCH); }
        else { S.missed++; snd.seq(MISS); if (S.missed >= 3) end(); }
      }

      function update() {                          // exactly once a tick, 60 a second
        S.t++;
        const start = input.take("start");         // a press, taken once
        const a = input.take("a");
        if (S.mode !== PLAY) {
          if (start || a) begin();
        } else {
          const speed = input.held.b ? 3 * fx.ONE : 2 * fx.ONE;     // held: true while the button is down
          if (input.held.left) S.x -= speed;
          if (input.held.right) S.x += speed;
          S.x = fx.clamp(S.x, 8 * fx.ONE, 312 * fx.ONE);
          S.wait--;
          if (S.wait <= 0) { drop(); S.wait = 50 - fx.clamp(S.score, 0, 30); }
          for (let i = 0; i < N; i++) if (stars[i].alive && S.mode === PLAY) fall(stars[i]);
        }
        snd.tick();                                // once an update, always
      }

      function draw() {                            // once a frame: reads the state, changes nothing
        gfx.clear(C.SKY);
        gfx.rect(0, FLOOR + 5, 320, 240 - FLOOR - 5, C.INK);
        gfx.text("SCORE " + S.score, 8, 4, C.WHITE, 1);
        gfx.textC("MISSED " + S.missed, 160, 4, S.missed > 0 ? C.RED : C.DIM, 1);
        gfx.textR("BEST " + S.best, 312, 4, C.DIM, 1);
        for (let i = 0; i < N; i++) if (stars[i].alive) gfx.blit(A.star, stars[i].x >> 8, stars[i].y >> 8, false);
        gfx.blit(A.hat, S.x >> 8, FLOOR, false);
        if (S.mode === TITLE) {
          gfx.textC("MY GAME", 160, 80, C.GOLD, 3);
          if ((S.t & 32) === 0) gfx.textC("PRESS START", 160, 120, C.WHITE, 1);
        }
        if (S.mode === OVER) {
          gfx.textC("THE END", 160, 80, C.RED, 3);
          gfx.textC("SCORE " + S.score, 160, 112, C.WHITE, 1);
          if ((S.t & 32) === 0) gfx.textC("PRESS START", 160, 130, C.WHITE, 1);
        }
        gfx.present();
      }

      /* What a replay hashes each tick: everything that decides what happens next. */
      function stateDigest() {
        DIG[0] = S.mode; DIG[1] = S.t; DIG[2] = S.x; DIG[3] = S.score; DIG[4] = S.missed; DIG[5] = S.best; DIG[6] = S.wait;
        DIG[7] = S.shows; DIG[8] = S.caught;
        for (let i = 0; i < N; i++) {
          const s = stars[i];
          DIG[9 + i * 4] = s.alive ? 1 : 0; DIG[10 + i * 4] = s.x; DIG[11 + i * 4] = s.y; DIG[12 + i * 4] = s.vy;
        }
        return DIG;
      }
      /* Numbers the tape's writer prints where a recording ends, to show the game was played.
         Count over the whole recording: a score starts again with every game. */
      function stats() { return { shows: S.shows, caught: S.caught, best: S.best, score: S.score, missed: S.missed }; }

      return HOCUS.run({
        update: update, draw: draw,
        setMuted: function (m) { snd.setMuted(m); },
        destroy: function () { con.teardown(); },
        gesture: function () { snd.poke(); }
      }, stateDigest, stats);
    }
  });
})();
```

`games/scarf-trick/` is the larger example: a grid, a ring of positions, three lives, and a small bot that writes its tape.

## 5. The loop

Run everything from the repository's root. Once, on a fresh clone:

```
npm install
npx playwright install chromium
```

Then, for a game with the id `my-game`:

| Step | Command | It worked when |
|---|---|---|
| 1 | write `games/my-game/cart.json`, `assets.js` and `game.js` | |
| 2 | add `"my-game"` to `carts` in `hocus.json`, then `npm run carts` | it prints the list with your id in it |
| 3 | `node tools/portlint.js` | `portlint ok` |
| 4 | `npm run jsc -- my-game` | `jsc my-game: wrote firmware/cartridges/my-game/` |
| 5 | `node tools/shot.js my-game` and `node tools/shot.js my-game --cover` | you opened the pictures in `shots/` and they are right |
| 6 | `node tools/tape.js my-game "wait:30 start right:60 left:90" --random 2 --ticks 1800` | the stats it prints show the game was played |
| 7 | `node tools/shot.js my-game 300 900 1500` | you looked at the game being played |
| 8 | `node tools/replay.js my-game --write` | the `emulator`, `C`, `cover` and `C with JSC_CHECK` lines all say `ok` |
| 9 | `npm test` | it ends with `smoke ok` and exits 0 |

Steps 3 and 4 are quick. Run them after every change, and fix what they name before going on. The compiler stops at the first thing it refuses and gives the line.

The script in step 6 suits the sample. Write one for your own game: it has to press what your game needs to begin (a game that waits for A after Start needs `start a`), and then do something the game rewards. Read the stats the tape tool prints. Where random buttons cannot score, as in most games of aim or timing, give the game a player instead (section 11, "A player of its own").

After any later change to `game.js` or `assets.js`: step 4 again, then step 8 if the game plays or draws differently on purpose, with a new tape first (step 6) if the old one no longer reaches the part you changed. `npm test` fails while the C on disk is behind `game.js`, and while a golden is behind the game.

To play it yourself: `npm start`, then open `http://localhost:8080`. Arrows or WASD are the pad, J K L and ; are A B C D (Z X C V too), Enter or Space is Start, Backspace or Tab is Select, Escape is Home, M mutes.

`npm run firmware` builds the console's firmware. It needs ESP-IDF, and a game does not need it to be proved: the replay already runs the C on this machine.

## 6. What game.js must look like

The compiler reads the file's shape, so keep the skeleton's:

- One `(function () { ... })();` around everything, with `"use strict"` and the two `typeof` guards at the top.
- Module level, outside `create`: constants, tables, `MANUAL`, the sounds, `loadPalette(g)`, `drawCover(g, w, h, tick)`, and helpers that work on plain numbers. Code here cannot see `gfx`, `fx` or the state. A helper that draws takes the console's drawing object as a parameter, as `loadPalette(g)` does.
- `MANUAL` is the device's HOW TO PLAY screen and must have that name: lines of at most 52 characters, capitals, and a first character of `*` makes a heading.
- `ROM.register({ ... })` with `id`, `title`, `tagline`, `blurb`, `base`, `buttons`, `cover`, `manual` and `create`. `cover` is exactly `HOCUS.cover(drawCover)`, and `drawCover` is a module level function.
- `buttons` labels the face buttons the game uses: `{ a: "JUMP", b: "FIRE" }`. Label every one of A, B, C and D that the game reads, and none that it does not. The browser test checks this.
- `manual` returns a little HTML for the panel under the browser's screen. It is the only place where lower case and HTML belong.
- `create(api)` starts with `const con = HOCUS(api)` and takes what it needs from it: `gfx`, `snd`, `fx`, `rng`, `input`, `save`. It declares the state, the functions, and ends with `return HOCUS.run({ update: update, draw: draw, setMuted: ..., destroy: ..., gesture: ... }, stateDigest, stats);`. Copy the three small hooks as they are. The compiler drops them. It also drops a fourth, `__bot`, which a game may add for its player to read (section 11).
- `stateDigest()` fills a named `Int32Array` of fixed length (256 slots at most) and returns it. `stats()` returns an object literal of numbers.
- Do not call `api.setStatus`. The browser test waits for the status line to show the game's title.

Text on the menu: `title` is drawn at scale 2 (24 characters at most, and shorter reads better), `tagline` at scale 1 (48 at most), and `blurb` wraps at 48 columns into four lines.

## 7. The language

The compiler accepts a part of JavaScript and refuses the rest with the line and what to write instead. This is what a game is written in.

### What compiles

- `const` and `let`, `if`, `for`, `while`, `do`, `break`, `continue`, `return`, `?:`, `&&`, `||`, `!`.
- The whole-number operators: `+ - * %`, `<< >> >>>`, `& | ^ ~`, the comparisons, and `+= -= *= %= <<= >>= |= &= ^= ++ --`.
- Named functions, declared at module level, in `create`, or inside another function. A function may take numbers, strings, one of your objects, or the console's drawing object.
- One state object, `const S = { mode: 0, x: 0, ... }`, and other object literals. Each becomes a C struct, so an object has a fixed set of named fields, and a field holds one kind of value.
- Tables: `const SPEEDS = [128, 256, 384]`, `const ROWS = [[1, 2], [3, 4]]`, `const NAMES = ["RED", "GREEN"]`.
- A pool of objects, made once in `create`: `const pool = []; for (let i = 0; i < N; i++) pool.push({ alive: false, x: 0, y: 0 });`. Then `pool[i].x`, `const p = pool[i]`, `let best = null; ... best = pool[i]; if (best) ...`, and passing `pool[i]` to a function.
- Typed arrays of a fixed size: `new Uint8Array(n)`, `new Int16Array(n)`, `new Int32Array(n)` and their `Int8`, `Uint16` and `Uint32` kin, with `[i]`, `.length`, `.fill(v)` and `.set(other)`. Use them for grids. There is no float array.
- Lists that grow: declared `[]` at module level or in `create`, grown with `push` one value at a time, emptied with `.length = 0`, searched with `indexOf`. See "A list has room" below.
- Text: literals, `"SCORE " + n`, `String(n)`, a `let` that holds a string, `===` between strings, and `.length`, `charAt`, `charCodeAt`, `slice`, `substring`, `indexOf`, `toUpperCase`, `toLowerCase`. A number may be passed where a draw call takes text.
- `null` for "no object", and `throw new Error("...")`, which stops the game.
- Every call in section 8. Nothing else from outside exists: no `Math`, no `console`, no `window`.

Code that only builds constant data, such as a table filled by a loop in `create` and never written again, is run on the build machine and its result is stored. That is why `assets.js` may use any JavaScript: only its values reach the console.

### What is refused, and what to write

| You wrote | The compiler says | Write |
|---|---|---|
| `a / b` or `a /= b` | bare division; cartridges divide with fx.div or a shift | `a >> 1` to halve, `fx.div(a, b) >> 8` for whole numbers, `fx.div(a, b)` in 24.8 |
| `1.5`, `0.5 * x` | a float literal; cartridges are integer | 24.8 numbers: `x + (x >> 1)`, `(x * 3) >> 1` |
| `Math.floor`, `Math.abs`, `Math.min`, `Math.random`, ... | unknown name Math | `>> 8`, `fx.abs`, `fx.clamp`, `rng.range`, or a helper from section 13 |
| `list.forEach(...)`, `map`, `filter`, `some` | .forEach() is not in the subset | `for (let i = 0; i < n; i++)` |
| `for (const p of pool)` | for..in and for..of are not in the subset; loop over an index | the same |
| `const f = function () {}` or `() => {}` | functions as values are not in the subset yet; declare a named function | `function f() {}` |
| `` `score ${n}` `` | template strings are not in the subset; use + | `"SCORE " + n` |
| `switch (m) { ... }` | switch is not in the subset yet | `if` and `else if` |
| `x ** 2` | the operator ** is not in the subset | `x * x` |
| `n.toString()` | .toString() is not in the subset | `"" + n` or `String(n)` |
| `pool.splice(i, 1)` | .splice() is not in the subset | an `alive` flag in a pool |
| `gfx.circle(...)`, `gfx.line(...)`, `input.pressed(...)` | gfx.circle is not in the console API | the calls in section 8, and section 13 |
| `const [a, b] = pair`, `try`, labels, `this`, `class`, `new Thing()` | not in the subset | plain names, `if`, functions and object literals |
| `const BIG = 100000 * 100000` | the constant 10000000000 does not fit int32 | smaller numbers |

Two more that come up:

- **"two calls whose order matters inside a condition's branch; take them into locals first"**, and its kin **"x || y as a value needs x without effects; take it into a local"**. Calls with an effect (`rng.range`, `input.take`, a function that changes the state) sit inside a `?:`, `&&` or `||` that is used as a value. Take each into a `const` first, then combine the consts: `const a = input.take("a"), b = input.take("b"); const hit = ready && (a || b);`. Inside the test of an `if` they are fine.
- **"a nested function reads its owner's parameter k; pass it in instead"**. A function declared inside another may use its owner's locals and not its parameters. Copy the parameter into a local first (`const base = k;`), or give the inner function a parameter of its own.
- **"q is both int and str"**. A name or a field holds one kind of value for the whole game: a number, a text, or one shape of object. Use two names.
- **"a struct's fields are named, not computed"**. `obj[key]` does not exist. Use a table and an index: `SPEEDS[kind]`.

### A list has room

A list that grows by `push` becomes a C array of a fixed size. The compiler counts the pushes it can count (the pool loop above). Where it cannot, the list gets room for 16, and the push that would pass it stops the game on the console, while the browser carries on. The replay shows it:

```
replay my-game: the C stopped
cartridge stopped: game.js line 74 pushes past the room of TRAIL (room 16; set capacity under build in games/my-game/cart.json)
```

Either guard the push (`if (TRAIL.length < 40) TRAIL.push(v)`) and give the list that room in `cart.json`, or use a pool:

```json
"build": { "capacity": { "TRAIL": 40 } }
```

For anything that comes and goes while the game runs (shots, enemies, sparks), a pool of fixed size with an `alive` flag is the simple and safe shape.

### Numbers

- Every number is a 32-bit whole number, from -2,147,483,648 to 2,147,483,647. Keep every value you store inside that. Where you want a value to wrap, as in a hash, say so with `| 0`. The replay's last line, `C with JSC_CHECK`, stops at the `game.js` line where a stored number did not fit.
- A position or a speed is 24.8 fixed point: `fx.ONE` is 256 and is one pixel. `160 * fx.ONE` is the middle of the screen, `x >> 8` is the pixel to draw at, and a speed of 384 is a pixel and a half a tick.
- `fx.mul(a, b)` multiplies two 24.8 numbers. The product `a * b` must stay under 2,147,483,648 before the shift, so multiply a position by a factor near one, and never two positions.
- `fx.div(a, b)` divides two 24.8 numbers and gives 0 when `b` is 0. For whole numbers of 0 or more, `fx.div(a, b) >> 8` is `a` divided by `b`, rounded down, for results under about 8 million. Give it the two whole numbers as they are, with no shift on either: the row of cell `i` in a grid 12 wide is `fx.div(i, 12) >> 8`, and its column is `i - row * 12`. Section 13 has this as `idiv`.
- `%` keeps the sign of its left side, as in JavaScript. Never take `%` of 0: the browser shrugs and the console stops.
- An angle is 0 to 255 for the whole circle. `fx.sin(a)` and `fx.cos(a)` give -256 to 256. To move at a speed `v` along an angle `a`: `x += fx.mul(fx.cos(a), v); y += fx.mul(fx.sin(a), v);`.
- Stay inside your arrays. Reading past the end gives nothing in the browser and whatever lies there on the console, and the two then play differently.

## 8. The console's calls

`const con = HOCUS(api)`, then `con.gfx`, `con.snd`, `con.fx`, `con.rng`, `con.input`, `con.save`. Every argument is a whole number unless the table says otherwise.

### Drawing: gfx

| Call | What it does |
|---|---|
| `clear(idx)` | fills the screen with a colour |
| `rect(x, y, w, h, idx)` | a filled rectangle |
| `frame(x, y, w, h, idx)` | a one pixel outline, inside `w` by `h` |
| `hline(x, y, w, idx)`, `vline(x, y, h, idx)` | a line along a row, or down a column |
| `pixel(x, y, idx)` | one pixel |
| `blit(sprite, x, y, flipX, remap)` | a sprite, its anchor at (x, y). `flipX` is true or false. `remap` is left out, or a 256 byte table that swaps colours |
| `text(s, x, y, idx, scale)` | text with its top left at (x, y) |
| `textC(s, x, y, idx, scale)`, `textR(...)` | text centred on x, or ending at x |
| `textW(s, scale)` | how many pixels wide the text is |
| `clip(x, y, w, h)`, `clipOff()` | keep drawing inside a rectangle, and stop. Turn it off before `draw` returns |
| `palSet(idx, r, g, b)` | set one colour, each part 0 to 255 |
| `palLoad(bytes)` | set all 256 from 768 bytes |
| `palFade(k)` | every colour scaled by k over 256: 0 is black, 256 is as loaded |
| `surface(w, h)`, `layer(surf, sx, sy, dx, dy, w, h)` | a large picture you paint once, and a copy of a part of it to the screen |
| `present()` | the last line of `draw()` |

Everything is clipped to the screen, so drawing partly or wholly off it is safe. Nothing stays on the screen between frames: `draw()` paints the whole picture every time. There is no line, circle, rotation, scaling of sprites or see-through blending. `gfx.shade` is in the browser only and does not compile.

A surface is for a background too costly to redraw: `const BG = gfx.surface(320, 240);` in `create`, painted there by writing palette indices into `BG.data[y * 320 + x]`, then `gfx.layer(BG, 0, 0, 0, 0, 320, 240)` in `draw`. Its sizes are constants and it has a name.

### Buttons: input

| Call | What it gives |
|---|---|
| `input.held.left` (any of the ten names) | true while the button is down |
| `input.take("a")` | true once for a press made in the last 8 ticks, then the press is gone |
| `input.peek("a")` | the same without using the press up |

Use `held` for moving and `take` for a tap. Take each button the game reads once, at the top of `update`, into a `const`, on every tick and in every mode. A press that nobody takes stays ready for 8 ticks, so the Start that began the game can otherwise fire its first shot.

### Chance: rng

| Call | What it gives |
|---|---|
| `rng.seed(n)` | start the generator. Call it once in `create`, with a fixed number |
| `rng.range(n)` | 0 to n - 1 |
| `rng.between(a, b)` | a to b - 1 |
| `rng.next()` | 32 random bits. Mask it: `rng.next() & 7` |

Call `rng` from `update` and the functions it calls, never from `draw`.

### Fixed point: fx

`fx.ONE` (256), `fx.mul(a, b)`, `fx.div(a, b)`, `fx.floor(a)` (the same as `a >> 8`), `fx.sin(angle)`, `fx.cos(angle)`, `fx.abs(a)`, `fx.clamp(a, lo, hi)`, `fx.sign(a)` (-1, 0 or 1), `fx.asr(a, n)` (the same as `a >> n`), and `fx.dist(dx, dy)`, a quick distance that is the longer side plus half the shorter.

### Sound: snd

| Call | What it does |
|---|---|
| `snd.note(ch, hz, len, vol, env)` | one note now. `len` in ticks, `vol` 0 to 255, `env` 0 flat, 1 fading, 2 plucked |
| `snd.seq(ROWS)` | a short tune or effect: rows of `[ticks after the row before, ch, hz, len, vol, env]`, in a named table. 64 rows can wait at once |
| `snd.engine(ch, hz, vol, duty)` | a held voice you retune every tick. `hz` of 0 stops it. `duty` 0 to 3 on channels 0 and 1 |
| `snd.silence(ch)` | stop a channel |
| `snd.tick()` | the last line of `update()`, once, always |

Channels 0 and 1 are pulse, 2 is a triangle, 3 is noise (`hz` there sets how coarse it is). A new note on a channel cuts the one before, so give effects that overlap different channels. Notes, in hertz: C4 262, D4 294, E4 330, F4 349, G4 392, A4 440, B4 494, C5 523, D5 587, E5 659, G5 784, A5 880, C6 1047.

Music from a file exists (`snd.music`), and it plays from the console's SD card with tools this starter does not explain yet. Give a game chip sounds.

### The save: save

`const SAVE = save.read();` in `create` gives the game's 256 bytes, all zero the first time. Put a mark in the first two bytes so a blank or foreign save is known, keep numbers as bytes (`SAVE[2] = n & 255; SAVE[3] = (n >> 8) & 255;`), and call `save.write(SAVE)` when something worth keeping changes, such as a new best score. Never every tick: on the console it writes to flash.

### The rest

`con.tick` is the console's tick count, starting at 0 when the game starts. Read only. A counter of your own in `S` is usually what you want, because it is in your digest.

## 9. Playing the same everywhere

A tape played through the browser's JavaScript and the console's C must give the same state and the same picture on every tick. The compiler and the replay hold most of that for you. These rules are the part that is yours:

1. **`update()` is the game.** It runs once a tick, reads the buttons, moves everything and starts the sounds. It ends with `snd.tick()`.
2. **`draw()` only draws.** It never changes `S`, a pool, a list or the generator. A slow console skips frames, never ticks, so anything `draw` changed would change at a different pace there. No test catches this one. It ends with `gfx.present()`.
3. **One clock.** Count ticks in your state: `S.t++`. A blink is `(S.t & 32) === 0`. A delay is a counter that runs down.
4. **One generator.** `rng.seed(fixed number)` once in `create`, then `rng` only from `update`.
5. **The digest holds the game.** `stateDigest()` writes every number that decides what happens next into its `Int32Array`: the mode, the counters, the player, and every field of every object in a pool (or a running hash of a big grid: `h = (h * 31 + GRID[i]) | 0`). What is left out is not compared, and a difference there goes unseen until it shows somewhere else. Booleans go in as `flag ? 1 : 0`.
6. **`create` starts from nothing.** It runs again at every launch, and must set every piece of state itself.

## 10. Pictures: colours, sprites, text, the card

**Colours.** A game sets its own colours, at indices from 16 to 239: the sample has 64 to 70, Scarf Trick 32 to 57 and Curtain Call 80 to 107. Two games may use the same indices, because a game sets its colours when it starts and the menu gives every card colours of its own. Index 0 is see-through in a sprite, so do not use it for a colour. 240 to 255 are the menu's. Set every colour you draw with, in `loadPalette`, called in `create` and at the top of `drawCover`. The replay compares the picture as palette indices, so it cannot see a colour you forgot to set or set wrongly: look at the pictures.

**Sprites.** A sprite is `{ w, h, ax, ay, data }`, `data` holding `w * h` palette indices row by row. Draw them as text grids in `assets.js` with the `spr` helper. `blit(sprite, x, y, flip)` puts the sprite's pixel (`ax`, `ay`) at (x, y), so an anchor in the middle makes a sprite easy to place and to test for a hit, and a flipped sprite stays on its own centre. Frames of an animation are an array: `A.frames[(S.t >> 3) & 1]`.

**Text.** Capitals, digits, space and `. , : / - ! + ' ?` and the pound sign. Lower case is drawn as capitals, and any other character draws nothing. A line of n characters is `(n * 6 - 1) * scale` pixels wide and `7 * scale` high: 53 characters fit across the screen at scale 1, 26 at scale 2 and 17 at scale 3. Scales are whole numbers.

**The card.** `drawCover(g, w, h, tick)` draws the game's 46 by 40 card on the menu, on every frame, with (0, 0) at the card's top left. `g` takes the same calls as `gfx`, and `tick` is there to animate with. It sets its own colours on every call. It may draw with 44 different colours at most, however many `loadPalette` sets: that is the room the console's menu has for one card, and a 45th is shown as the nearest of the 44. None from 240 up. Draw something that reads at that size: a sprite or two, not small text. `node tools/shot.js <id> --cover` shows it six times its size.

**The screen.** Keep a margin: a few pixels from each edge. Scarf Trick keeps its score line in the top 16 rows and plays below it.

## 11. The tape and the golden

A tape is one number for each tick: which buttons are held, and which were pressed on that tick. `tools/tape.js` writes it from a short script and plays the game while it writes:

```
node tools/tape.js my-game "wait:30 start right:60 left:90" --random 2 --ticks 1800
```

| Step | Meaning |
|---|---|
| `wait:30` | nothing held for 30 ticks |
| `right:60` | held for 60 ticks, and its first tick is a press |
| `left+a:20` | several buttons at once |
| `start` | a tap: 2 ticks down, 2 ticks up |
| `--repeat N` | the script N times over |
| `--random S --ticks N` | after the script, random holds and taps from seed S, until tick N |

It ends with the game's own `stats()` where the recording stops:

```
tape: 1800 ticks -> games/my-game/tape.json; where it ends: {"shows":5,"caught":2,"best":1,"score":0,"missed":0}. Now: node tools/replay.js my-game --write
```

Read that line. Here five games were started, two stars were caught and a best score was saved, so the recording went through the start, play, the loss and the save. A tape on which nothing was scored and nothing was lost proves little: change the script or the seed until the recording reaches the game. That is also why `stats()` should count over the whole recording, as `shows` and `caught` do. A score starts again with every game, and the last game on a tape is often a short one.

Thirty to sixty seconds (1,800 to 3,600 ticks) is plenty for a game that random buttons can play. They play badly, which is fine for a proof.

### A player of its own

Random buttons cannot aim. In a game of aim or timing, such as a ball and a bat, they score by luck and never reach what comes after the first screen: a cleared level, a faster round, a boss. Give such a game a player, `games/<id>/bot.js`, and the tape tool asks it for the buttons:

```
node tools/tape.js my-game --bot --ticks 3600
```

`games/my-game/bot.js`

```js
/* The player that records My Game's tape. */
"use strict";
const MODE = 0, HAT = 2, STARS = 9;       // places in the digest that stateDigest fills
const PLAY = 1, N = 6;

module.exports = function (d, t) {
  if (d[MODE] !== PLAY) return t % 120 === 90 ? { press: "start" } : null;   // let the title show, then Start
  let x = d[HAT], low = -1;
  for (let i = 0; i < N; i++) {
    const s = STARS + i * 4;                // a star is four numbers: alive, x, y, speed
    if (d[s] !== 0 && d[s + 2] > low) { low = d[s + 2]; x = d[s + 1]; }
  }
  const off = (x - d[HAT]) >> 8;            // pixels from the hat to the lowest star
  if (off > 2) return { hold: off > 40 ? "right+b" : "right" };
  if (off < -2) return { hold: off < -40 ? "left+b" : "left" };
  return null;
};
```

```
tape: 3600 ticks played by games/my-game/bot.js -> games/my-game/tape.json; where it ends: {"shows":6,"caught":33,"best":13,"score":0,"missed":0}. Now: node tools/replay.js my-game --write
```

That is the sample game played by a player that goes for the lowest star: 33 stars caught over six games and a best of 13, against two for the random buttons above.

- The function is called once a tick, before that tick's `update`, with what the game shows a player and the tick's number.
- What the game shows is its digest, the array `stateDigest` returns, so the places in it are yours to name. A game can hand over something easier to read: a `__bot` function beside the hooks in `HOCUS.run`, returning an object, and the bot then gets that object (`games/scarf-trick/game.js` and its `bot.js`). `__bot` only reads the state. The compiler drops it.
- It answers with that tick's buttons: `hold` is what `input.held` reads, `press` is what `input.take` and `input.peek` read, and either can be left out. Several buttons are joined with `+`. `null` is no buttons.
- It may keep its own variables between calls. It must give the same answers every time, so no `Math.random` and no clock.
- A bot is plain JavaScript that runs on a laptop. The compiler's rules do not apply to it, and `Math`, `/` and decimals are fine there.
- A player that never fails records a game nobody loses. Have it lose on purpose somewhere, as `games/curtain-call/bot.js` does once the second wall has dropped, so that the tape also holds a lost life, the end screen and a second game.

The longer the tape, the longer `npm test`. Curtain Call needs 9,600 ticks to bring a whole wall down, lose and start again, and its replay takes about six seconds.

Then the golden:

```
node tools/replay.js my-game --write
```

```
replay my-game: blessed games/my-game/golden.json, state roll 2995278747, pixel roll 4118513569, {"shows":5,"caught":2,"best":1,"score":0,"missed":0}
replay my-game emulator: ok over 1800 ticks, state roll 2995278747, pixels roll 4118513569
replay my-game C: ok over 1800 ticks, state roll 2995278747, pixels roll 4118513569
replay my-game cover: ok at shell ticks 0, 16, 37, 95, 160, 1234
replay my-game C with JSC_CHECK: ok over 1800 ticks, state roll 2995278747, pixels roll 4118513569
```

A roll is one number that sums up every tick of the recording, so two runs with the same roll played the same. `--write` records what the JavaScript does as the truth, then holds the C to it. Without `--write` it holds both to the golden on disk, which is what `npm test` does. The C half needs a C compiler (`cc`) on the machine, and is skipped with a note where there is none.

Bless again whenever the game plays or draws differently on purpose. The rolls change, and the commit says what changed them.

## 12. Looking at it

```
node tools/shot.js my-game                  five frames spread over the tape
node tools/shot.js my-game 0 300 900        the frames at those ticks
node tools/shot.js my-game --cover          the menu card
```

The pictures are PNG files in `shots/`, the screen at twice its size. Open them and check what a player would: is the text inside the screen and readable, are the sprites the right way up and the right colour, is anything drawn over something it should be under, does the title screen say how to start, does the end screen show the score. Check the numbers as well. The tests hold the C to the JavaScript, so a sum that is wrong in both passes every one of them: the agent that wrote Curtain Call worked out a brick's row wrongly, every test passed, and it found the mistake only by reading the score off a picture. Before there is a tape, the frames are of a game nobody is touching, which is the right way to see the title screen.

To show the game to people, `node tools/clip.js my-game` plays the tape and writes what a post needs to `clips/`: a video and a GIF in landscape (16:9) and portrait (9:16), a poster for each, and a 1200 by 630 card for link previews. Each opens with a title card made from `cart.json`, so fill in `title`, `made_with` and `by` first. `--from` and `--seconds` choose the part of the tape, `--poster` the poster's tick, and `--no-video` skips the videos, which need ffmpeg. The same tape gives the same files every time.

## 13. Recipes

All of these compile. Declare them in `create` where they use `gfx` or `fx`.

```js
function imin(a, b) { return a < b ? a : b; }
function imax(a, b) { return a > b ? a : b; }

/* Whole number division, rounded down, for a of 0 or more and b above 0. */
function idiv(a, b) { return fx.div(a, b) >> 8; }

/* The whole square root of n, for n of 0 or more. */
function isqrt(n) {
  let v = n, r = 0, bit = 1 << 30;
  while (bit > v) bit >>= 2;
  while (bit !== 0) {
    if (v >= r + bit) { v -= r + bit; r = (r >> 1) + bit; }
    else r >>= 1;
    bit >>= 2;
  }
  return r;
}

/* A line from one pixel to another. */
function line(x0, y0, x1, y1, idx) {
  const dx = fx.abs(x1 - x0), dy = -fx.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let x = x0, y = y0, err = dx + dy;
  while (x !== x1 || y !== y1) {
    gfx.pixel(x, y, idx);
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
  }
  gfx.pixel(x1, y1, idx);
}

/* A filled circle. */
function disc(cx, cy, r, idx) {
  for (let y = -r; y <= r; y++) {
    const w = isqrt(r * r - y * y);
    gfx.hline(cx - w, cy + y, 2 * w + 1, idx);
  }
}
```

More shapes that work:

- **Modes.** `const TITLE = 0, PLAY = 1, OVER = 2;` and `S.mode`, with `if (S.mode === PLAY) ... else if ...` in both `update` and `draw`.
- **A grid.** `const GRID = new Uint8Array(GW * GH);` and `GRID[y * GW + x]`. Check `x` and `y` are inside before you read.
- **Two boxes touching.** `fx.abs(ax - bx) < halfWidths && fx.abs(ay - by) < halfHeights`, with anchors at the sprites' centres.
- **A countdown.** `S.wait--; if (S.wait <= 0) { ...; S.wait = 50; }`.
- **A shuffle.** `for (let i = n - 1; i > 0; i--) { const j = rng.range(i + 1); const t = BAG[i]; BAG[i] = BAG[j]; BAG[j] = t; }`.
- **Getting harder.** Let a speed or a delay follow the score through `fx.clamp`, so it stops at a level a person can still play.

## 14. Budgets and limits

| | |
|---|---|
| A game's code | 256 KB compiled |
| Its state and tables | 64 KB |
| Surfaces | 1 MB in all |
| Its assets | 2 MB |
| `update()` on the console | under 4 milliseconds |
| `draw()` on the console | under 8 milliseconds |
| The digest | 256 slots |
| Sounds waiting in `snd.seq` | 64 rows |
| The menu | six games |
| A card | 46 by 40, 44 colours |

A small game is nowhere near these. What costs is drawing pixel by pixel: tens of thousands of `gfx.pixel` calls a frame is too many. Use `rect`, `hline` and sprites, or paint a surface once and lay it with `gfx.layer`. On the console a screen that changes everywhere is shown at about 30 frames a second and a mostly still one at 60. The ticks hold at 60 either way, which is why the game lives in `update`.

## 15. Say what made it

Hocus Pocket is built with AI models and is proud of it. So every game says what made it, and saying so is part of finishing:

- `made_with` in `cart.json` names the model and the tool: `["Claude (Anthropic), in Claude Code"]`. It is required. A game made by hand has an empty list.
- `by` names the person the game was made for or by.
- Add a line for the game to `CREDITS.md`, with the model beside the person, and name it in the list near the top of `README.md` ("In it:").
- If you commit, keep the co-author line your tool adds to the message.

## 16. When something fails

| What you see | What it means | Do |
|---|---|---|
| `jsc`: `game.js:LINE: ...` and a line of your code | the compiler refused something | section 7, then run it again. It reports one thing at a time |
| `jsc`: `x is both int and str` | a name or a field holds two kinds of value | give each kind its own name or field |
| `carts: ... is behind hocus.json` | the lists are older than `hocus.json` | `npm run carts` |
| `carts: ... would share the C prefix` | two ids have the same initials | add `"build": { "prefix": "xy" }` to your `cart.json` |
| `layout: 1 thing out of place`, then a line about your game | a file is missing, a folder in `games/` is not listed in `hocus.json`, or `cart.json` and `game.js` disagree on the title or tagline | do what the line says |
| `layout`: `"license" is needed before the game is shared` | `check-layout.js --share` was run, and the game names no licence | the licence is its owner's choice. Ask which, then add `"license"` to `cart.json` (`docs/STANDARD.md`, Licences) |
| `portlint FAILED`, a line marked `[pass 1]` or `[pass 2]` | `Date`, `window`, `document`, `fetch`, `setTimeout`, a decimal number or a `/` is in `game.js` | use the console's calls and whole numbers |
| `portlint FAILED`, a line marked `[pass 3]` | a long dash is in a text file you wrote, a comment or a JSON file included | use a comma, a colon or a full stop |
| `the C in firmware/cartridges/<id> is not what game.js compiles to now` | you changed the game and did not recompile | `npm run jsc -- <id>` |
| `replay ... emulator: FAILED`, with `(golden ...)` | the game no longer does what the golden recorded | if you meant it, `--write`. If not, you broke something |
| `replay ... C: FAILED ... diverges at tick N` | the C and the JavaScript part ways at tick N | a number past 32 bits, a read outside an array, `%` of 0, or state changed in `draw`. `node tools/shot.js <id> N` shows the moment |
| `replay: the C stopped` and `pushes past the room of X` | a list outgrew its room | section 7, "A list has room" |
| `C with JSC_CHECK: ... stopped` at a `game.js` line | a number stored there did not fit 32 bits | keep it smaller, or wrap it with `\| 0` if wrapping is what you mean |
| `replay: the golden was made from another tape` | you wrote a new tape | `node tools/replay.js <id> --write` |
| `tape: --bot needs games/<id>/bot.js` | the game has no player | write one (section 11), or give the tape tool a script |
| `tape: ... names no button` | a script step or a bot's answer has a name that is not a button | the ten names are in section 2 |
| the tape's stats show nothing scored | the script or the bot never reached the game | press what the game needs to begin, then look at `node tools/shot.js <id>` |
| `smoke FAILED`: a button `is lit` or `is dimmed` | `buttons` in the registration does not match what the game reads | label exactly the buttons it uses |
| `smoke FAILED`: `the status line says ...` | the game set the status line | remove `api.setStatus` |
| `smoke FAILED`: a page error | the game threw in the browser in its first seconds | `node tools/shot.js <id>` runs it without a browser and names the tick and the line |
| `smoke` cannot start a browser | Chromium is not installed | `npx playwright install chromium`. If it cannot be installed, say so in your report: the eight checks before it still count |

## 17. Before you say it is done

- [ ] `npm test` exits 0, and you read its last lines.
- [ ] You opened pictures of the title screen, of play and of the end, and the card, and they are right, the numbers on them included.
- [ ] The tape's stats show the game was played: something scored, something lost.
- [ ] Every button the game reads is labelled in `buttons`, and the title screen or `MANUAL` says what each does.
- [ ] `MANUAL` and `manual()` explain the goal and the controls.
- [ ] The game can be lost or finished, shows the result, and Start begins it again.
- [ ] Left alone on its title screen for a minute it sits there, and nothing in it runs off the screen or stops.
- [ ] Every number that decides what happens next is in the digest, and `draw()` changes nothing.
- [ ] `cart.json` says who made it and what with, and `CREDITS.md` has the game.
- [ ] You changed nothing outside `games/<id>/`, `firmware/cartridges/<id>/`, the three generated lists, `hocus.json`, `CREDITS.md` and `README.md`.
- [ ] Your report says which parts of the game the tape never reaches, if there are any.

Then report what is true: what the game is, the last lines of `npm test`, and anything that did not work or that you did not check.

## 18. What is not here yet

- **Sharing.** There is no portal to list a game on yet. Do not push, publish or open a pull request unless the person you are working for asks. A game needs a licence before it is shared, named by `license` in its `cart.json`. That choice belongs to the person: ask, and leave the key out until you have an answer. `node tools/check-layout.js --share` is the check a repository has to pass first, and `docs/STANDARD.md` has the licences a shared game may carry.
- **Music from files**, as said in section 8.
- **`switch`**, functions as values, lookups by a text key, and lists that drop an item from the middle are not in the compiler yet.
- **Hardware files.** `hardware/` says where a case and wiring will go. They are not in yet.
