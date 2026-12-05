/* Encore's assets: the palette and the sprites. One global, and nothing registered.
   Curtain Call's, with a blue curtain. */
var ENCORE_ASSETS = (function () {
  "use strict";

  /* Indices 80 to 107. The six brick rows have a base, a light edge and a dark edge each. */
  var C = {
    INK: 80, CURT: 81, FOLD: 82, GOLD: 83, GOLD2: 84, WHITE: 85, DIM: 86, RED: 87, SHADOW: 88, SPOT: 89,
    ROW0: 90, ROW1: 93, ROW2: 96, ROW3: 99, ROW4: 102, ROW5: 105
  };

  /* index, red, green, blue */
  var pal = Uint8Array.from([
    80, 6, 10, 26,        81, 30, 84, 160,      82, 16, 52, 110,      83, 255, 214, 84,
    84, 190, 130, 24,     85, 246, 246, 252,    86, 120, 120, 160,    87, 240, 70, 80,
    88, 22, 16, 44,       89, 34, 26, 66,
    90, 232, 64, 78,      91, 255, 150, 158,    92, 140, 28, 44,
    93, 242, 130, 40,     94, 255, 190, 120,    95, 150, 70, 14,
    96, 244, 204, 50,     97, 255, 240, 150,    98, 150, 114, 10,
    99, 70, 200, 110,     100, 160, 250, 190,   101, 24, 110, 56,
    102, 60, 150, 240,    103, 150, 206, 255,   104, 20, 74, 150,
    105, 170, 90, 230,    106, 220, 170, 255,   107, 90, 40, 140
  ]);

  /* A sprite from rows of characters. key maps a character to a palette index,
     and any other character is index 0. (ax, ay) lands on the position of a blit. */
  function spr(rows, key, ax, ay) {
    var h = rows.length, w = rows[0].length, data = new Uint8Array(w * h);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) data[y * w + x] = key[rows[y].charAt(x)] || 0;
    return { w: w, h: h, ax: ax, ay: ay, data: data };
  }

  /* The ball: a little glowing orb, 4 by 4, anchored at its middle. */
  var orb = spr([
    ".WW.",
    "WGGg",
    "WGGg",
    ".gg."
  ], { W: C.WHITE, G: C.GOLD, g: C.GOLD2 }, 2, 2);

  /* A star for the title and the card. */
  var star = spr([
    "...G...",
    "..GGG..",
    "GGGGGGG",
    ".GGgGG.",
    ".Gg.gG.",
    "gg...gg"
  ], { G: C.GOLD, g: C.GOLD2 }, 3, 3);

  return { C: C, pal: pal, orb: orb, star: star };
})();
if (typeof module !== "undefined") module.exports = ENCORE_ASSETS;
