/* Scarf Trick's assets: the palette and the sprites, drawn here as text grids.
   Written by hand, because the game is small. A bigger cartridge keeps its art
   under games/<id>/src/ and generates this file with a build tool.

   It defines one global and registers nothing. index.html loads it before
   game.js, and tools/jsc reads it the same way to write the C. */
var SCARF_TRICK_ASSETS = (function () {
  "use strict";

  /* The colours sit at 32 to 57. The shell keeps 240 and up, and a range of
     its own lets the menu cover and the game agree on every index. */
  var C = { INK: 32, FLOOR: 33, FLOOR2: 34, CURTAIN: 35, FOLD: 36, GOLD: 37, GOLD2: 38, WHITE: 39, GREY: 40,
    PINK: 41, BLACK: 42, BAND: 43, DIM: 44, SILK: 45, SHINE: 51, SHADE: 57 };

  /* index, red, green, blue */
  var pal = Uint8Array.from([
    32, 10, 8, 24,       33, 30, 20, 58,      34, 36, 25, 68,      35, 176, 30, 52,     36, 116, 16, 36,
    37, 255, 208, 70,    38, 196, 136, 24,    39, 246, 246, 252,   40, 156, 156, 178,   41, 255, 150, 184,
    42, 6, 6, 10,        43, 226, 44, 66,     44, 124, 112, 168,
    45, 236, 64, 74,     46, 250, 146, 44,    47, 250, 224, 76,    48, 72, 204, 116,    49, 72, 144, 250,    50, 176, 96, 236,
    51, 255, 140, 146,   52, 255, 196, 120,   53, 255, 244, 160,   54, 150, 236, 176,   55, 150, 196, 255,   56, 214, 160, 255,
    57, 20, 14, 40
  ]);

  /* A sprite from rows of characters: key maps a character to a palette
     index, and anything not in it is index 0, which a blit leaves clear.
     (ax, ay) is the pixel that lands on the position a blit is given. */
  function spr(rows, key, ax, ay) {
    var h = rows.length, w = rows[0].length, data = new Uint8Array(w * h);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) data[y * w + x] = key[rows[y].charAt(x)] || 0;
    return { w: w, h: h, ax: ax, ay: ay, data: data };
  }

  var rabbit = spr([
    ".W....W.",
    ".WP..PW.",
    ".WP..PW.",
    ".WWWWWW.",
    "WWKWWKWW",
    "WWWWWWWW",
    "WWWPPWWW",
    ".WWWWWW."
  ], { W: C.WHITE, P: C.PINK, K: C.BLACK }, 0, 0);

  var star = spr([
    "...GG...",
    "...GG...",
    "GGGGGGGG",
    ".GGGGGG.",
    "..GggG..",
    ".GGggGG.",
    ".Gg..gG.",
    "gg....gg"
  ], { G: C.GOLD, g: C.GOLD2 }, 0, 0);

  /* Wider than its cell: the brim hangs two pixels over each side. */
  var hat = spr([
    "..GGGGGGGG..",
    "..GKKKKKKG..",
    "..GKKKKKKG..",
    "..GKKKKKKG..",
    "..RRRRRRRR..",
    "..GKKKKKKG..",
    "GGGGGGGGGGGG",
    "KKKKKKKKKKKK"
  ], { K: C.BLACK, G: C.GREY, R: C.BAND }, 2, 0);

  /* One silk per colour: the same knot, lit from the top left. */
  var silks = [];
  for (var i = 0; i < 6; i++) {
    silks.push(spr([
      ".BBBBBB.",
      "BLLBBBBB",
      "BLBBBBBB",
      "BBBBBBBB",
      "BBBBBBBB",
      "BBBBBBSB",
      "BBBBBSSB",
      ".BBBBBB."
    ], { B: C.SILK + i, L: C.SHINE + i, S: C.SHADE }, 0, 0));
  }

  return { C: C, pal: pal, rabbit: rabbit, star: star, hat: hat, silks: silks };
})();
if (typeof module !== "undefined") module.exports = SCARF_TRICK_ASSETS;
