# Writing a cartridge

A cartridge is plain JavaScript that calls `ROM.register()` at load time. The shell (`index.html`) loads the cartridges listed in `hocus.json`, in that order, after the runtime and before `ROM.boot()`. The order of the list is slot order.

Scarf Trick (`games/scarf-trick/`) is the complete example in this tree: one folder holding 281 lines of game, an asset file written by hand, a `cart.json`, a tape and a golden replay. Read it beside this page.

## The scripts that register nothing

A cartridge is two scripts: its `assets.js`, which defines one global and registers nothing, then its `game.js`, which registers. `games/cart-list.js`, written by `npm run carts`, loads both for every game on the list. Above them sits `runtime/console-shim.js`, which registers nothing either.

`runtime/console-shim.js` is the console in the browser. It defines one global, `HOCUS(api)`, which returns the `con` object described in `docs/CONSOLE-SPEC.md`: an 8-bit indexed framebuffer, a four channel chip synth and one stream channel, a seeded xorshift, the 24.8 helpers and a 256 byte save blob per cartridge, which the emulator mirrors to the page's storage so it survives a reload as it would survive a power cycle on the device. A cartridge is written against that surface and never against the browser, so the same file can be compiled to C for the console. The shim sits in `runtime/` and not in `games/` because `games/` is slot content and the shell derives slot order from the scripts loaded out of it.

`assets.js` holds the palette, the sprites and the tables. Scarf Trick's is written by hand, with the sprites as text grids. A larger cartridge can generate the file from sources under `games/<id>/src/` with a build tool of its own. A generated file carries a do not edit header, and the source is what gets changed.

## The C side

The device runs the same contract in C: `firmware/console/console.h` is
the API (`docs/CONSOLE-SPEC.md` names every call in both languages) and
`firmware/console/cart.h` is what `ROM.register()` becomes, a `cart_t` with
`init`, `update`, `draw`, `cover` and the menu text. Manual lines for the
device's HOW TO PLAY screen are at most 52 upper case columns, a `*` first
character marks a heading, and the shell keeps palette entries 240 to 255
for itself.

A cartridge's C is generated. `tools/jsc` compiles `game.js` and its assets
into `firmware/cartridges/<id>/` (`npm run jsc -- <id>`; its settings follow from its id, and `build` in
its `cart.json` overrides them), and nobody edits what it writes. A
cartridge stays inside jsc's subset (`tools/jsc/README.md`), which is what a
cartridge written against `con` already looks like: integer maths, named
functions, object literals as structs, arrays of fixed size, strings only
for text. `jsc --check-all --strict` in `npm test` refuses anything outside
it with the line and what to write instead, and fails when the C on disk is
not what `game.js` compiles to.

`node tools/replay.js <id>` then holds both forms to one recording: the
JavaScript under node with the real shim, and the C built with the laptop's
compiler, tick by tick in state and in pixels. Music needs no C at all:
`snd.music("audio/theme.mp3")` finds `theme.wav` in the cartridge's folder
on the console's SD card, made by `tools/build-music.js`.

A cartridge can also be written in C by hand against `console.h`. The test
cartridge, `firmware/console/testcart.c`, is one.

## Skeleton

Two files. This pair compiles with jsc and replays the same in JavaScript and in C; it was run through both before it was put on this page.

`games/my-game/assets.js`:

```js
/* My Game's assets. One global, and nothing registered. */
var MY_GAME_ASSETS = (function () {
  "use strict";
  var INK = 32, GOLD = 33;                      // palette indices the cartridge keeps for itself
  return {
    INK: INK, GOLD: GOLD,
    pal: new Uint8Array([INK, 16, 12, 28, GOLD, 255, 216, 102])   // index, red, green, blue
  };
})();
```

`games/my-game/game.js`:

```js
/* My Game: a cartridge for Hocus Pocket, written against the console shim. */
(function () {
  "use strict";
  if (typeof HOCUS !== "function" || typeof MY_GAME_ASSETS === "undefined") return;
  const A = MY_GAME_ASSETS;

  /* The console's HOW TO PLAY screen: at most 52 upper case columns, and * marks a heading. */
  const MANUAL = [
    "*MY GAME",
    "LEFT AND RIGHT MOVE THE BLOCK. A BEEPS."
  ];
  const BEEP = [[0, 1, 880, 4, 100, 1]];         // ticks to wait, channel, hertz, length, volume, envelope

  function loadPalette(g) {
    for (let i = 0; i < A.pal.length; i += 4) g.palSet(A.pal[i], A.pal[i + 1], A.pal[i + 2], A.pal[i + 3]);
  }

  /* The 46 by 40 card on the menu. It sets its own colours on every call. */
  function drawCover(g, w, h, tick) {
    loadPalette(g);
    g.clear(A.INK);
    g.textC("MY", w >> 1, 10 + ((tick >> 4) & 1), A.GOLD, 1);
    g.textC("GAME", w >> 1, 22, A.GOLD, 1);
  }

  ROM.register({
    id: "my-game",
    title: "MY GAME",                    // drawn at 2x in the 5x7 font, so keep it short
    tagline: "One line under the title",
    blurb: "Up to four lines of 48 characters in the menu panel.",
    status: "prototype",
    base: "games/my-game/",
    buttons: { a: "BEEP" },              // labels for A, B, C and D; a button left out is dimmed
    cover: HOCUS.cover(drawCover),
    // HTML for the panel under the emulator's screen
    manual: function () { return '<section><h2 class="sec-title">My Game</h2><pre>Left and right move the block. A beeps.</pre></section>'; },

    create: function (api) {
      const con = HOCUS(api), gfx = con.gfx, snd = con.snd, fx = con.fx, rng = con.rng;
      const S = { t: 0, x: 160 * fx.ONE };          // 24.8 fixed point: 256 is one pixel
      const DIG = new Int32Array(2);
      loadPalette(gfx);
      rng.seed(1);

      function update() {                            // exactly once per tick, 60 a second
        S.t++;
        if (con.input.held.left) S.x -= fx.ONE;
        if (con.input.held.right) S.x += fx.ONE;
        if (con.input.take("a")) snd.seq(BEEP);
        snd.tick();                                  // once per update, always
      }
      function draw() {                              // once per frame; reads the state and changes nothing
        gfx.clear(A.INK);
        gfx.textC("MY GAME " + S.t, 160, 100, A.GOLD, 1);
        gfx.rect((S.x >> 8) - 4, 150, 8, 8, A.GOLD);
        gfx.present();
      }
      function stateDigest() { DIG[0] = S.t; DIG[1] = S.x; return DIG; }   // what a replay hashes
      function stats() { return { ticks: S.t }; }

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

To put it on the menu and on the console, follow "Adding a cartridge" in `docs/BUILDING-FIRMWARE.md`: a `cart.json` beside the two files, one line in `hocus.json`, and `npm run carts`.

Three more things a registration can carry:

- `key: function (e) { ... }` on the object `create` returns takes the keys the shell does not keep. Use it for debug keys behind `con.dev`. The compiler drops it.
- `pure: { ... }` holds rules as plain functions, so a test under node can call them without booting the cartridge. The compiler drops it.
- `load: ["banks/big.js", ...]` names files too big to load with the page, relative to `base`. The shell fetches them as scripts on the first launch behind a LOADING screen and calls `create()` once all are in; a file that fails sends the player back to the menu. This is the browser's side only, and nothing in this tree uses it yet.

## The api object

`create(api)` is handed the shell's own object. A cartridge passes it to `HOCUS(api)` and uses what comes back; this table is what the shim itself stands on.

| Field | What it is |
|---|---|
| `canvas`, `ctx` | The 320x240 screen. `ctx.imageSmoothingEnabled` is false. Only the shim draws on it. |
| `W`, `H` | 320, 240 |
| `input.held` | Booleans: `up down left right a b c d start select`. True while the key or pad button is down. |
| `input.take(name)` | Returns true once if that button was pressed in the last 8 ticks, then clears it. Use for taps. |
| `input.peek(name)` | Same without clearing. |
| `font` | `drawText(ctx, s, x, y, colour, scale)`, `drawTextC` (centred on x), `drawTextR` (right-aligned to x), `textW(s, scale)`. 5x7 glyphs, 6 px advance. Upper case, digits, `. , : / - ! + ' ? £`. |
| `base` | Your asset prefix, e.g. `"games/my-game/"`. |
| `muted()` | Current global mute state. Also delivered through `setMuted(m)` right after `create`. |
| `setStatus(text)` | The small label under the pad. Use it for "Level 3" or "Paused". The compiler drops the call. |
| `home()` | Return to the menu programmatically. The shell calls your `destroy()` first. |

## Keys the shell keeps

Esc (home), M (mute), F (full screen). The D-pad is arrows or WASD, A/B/C/D are J/K/L/; (also Z/X/C/V), Start is Enter or Space, Select is Backspace or Tab. Anything else reaches `key(e)` if you define it. Debug keys and URL setups are gated on `con.dev`, which is true when the page is opened with `?dev`, and `con.arg(name)` reads one `?dev&name=value` argument, so a cartridge never names `location`. A cartridge with stages might read `index.html?dev&start=stage&stage=3` and open on its third.

## Rules

- Never call `requestAnimationFrame`, `setInterval` for game logic, or read `Date.now()` for gameplay. Count ticks.
- Never bind `window` or `document` listeners. If you need the first user gesture (to start music), implement `gesture()`.
- Do not create canvases, images or `<audio>` elements. A large background is a `gfx.surface(w, h)` the cartridge paints itself and copies with `gfx.layer`; music is `snd.music(path)` on the shim's stream channel.
- Assets are relative to `api.base`. Nothing external.
- Keep every pixel inside 320x240 and keep the pixel art 1:1. A 2x text scale is fine; a 1.5x anything is not.
- The menu, boot screen and shell text use the 5x7 font in mint `#8CFFD1`, amber `#FFD866`, dim `#6E8378` and white `#EDF3EE` on `#050A07`. Your game can use whatever palette it likes; the cover thumbnail should read at 46x40. The menu draws every cover out of one bank of colours and a cartridge's cover may load its whole palette over it, so a cover that needs particular colours sets its own entries on every call, in a range no other cover draws with (Scarf Trick uses 32 to 57; 240 up is the shell's).

## Checklist before a cartridge ships

- Boots from the menu, returns to the menu with Esc, and can be launched again without errors (no leaked timers or audio).
- Every button it uses has a label in `buttons`.
- `manual()` explains the controls and the goal.
- `node tools/smoke.js` passes. For every cartridge on the menu it checks the first item and that the buttons the cartridge does not label are dimmed, and it replays each tape in a real browser.
- `node tools/portlint.js` is clean.
- It has a tape and a golden in its folder, and `node tools/replay.js <id>` holds the JavaScript and the C to them in state and in pixels on every tick. Every commit that moves a roll says which rule moved it.
- It is on the list in `hocus.json`, `npm run carts` has been run since, and the firmware builds for the board.
- Every system the cartridge has is counted by a check tool, not only its outcomes. A rule with an asset and no effect on screen can sit unnoticed for days, because nothing fails. For every group on the sprite sheet, find the blit; for every rule, find the counter.
- Every screen a person walks through has been walked at real speed with nobody touching the pad, and looked at. A golden holds one fixed tape; a banner that outlives its moment only shows on the walk.
