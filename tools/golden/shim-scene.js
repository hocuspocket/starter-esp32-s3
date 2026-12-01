/* Fixed scene for the console shim golden check.
   Injected into index.html (which owns ROM.font.glyphs) by tools/golden/shim-check.js,
   so the shim draws text through the shell's real font and nothing is duplicated.
   Everything here is integer and seeded, so the scene is the same on every run.
   This is a test harness, not cartridge code: it may touch document and canvas. */
(function () {
  "use strict";

  var SEED = 0;
  function rnd(n) {                                   // plain LCG, local to the scene
    SEED = (Math.imul(SEED, 1103515245) + 12345) >>> 0;
    return (SEED >>> 16) % n;
  }

  function makeSprite(w, h, ax, ay, lo, hi) {
    var d = new Uint8Array(w * h);
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var edge = (x === 0 || y === 0 || x === w - 1 || y === h - 1);
        var hole = ((x + y) & 3) === 0;
        d[y * w + x] = hole ? 0 : (edge ? lo : lo + ((x * 3 + y * 5) % (hi - lo)));
      }
    }
    return { w: w, h: h, ax: ax, ay: ay, data: d };
  }

  window.__HOCUS_SCENE = function () {
    var cv = document.createElement("canvas");
    cv.width = 320; cv.height = 240;
    var ctx = cv.getContext("2d", { alpha: false });
    var con = window.HOCUS({ ctx: ctx, W: 320, H: 240, input: null, base: "" });
    var g = con.gfx;

    /* a palette load, so palLoad and palSet are in the picture */
    var bank = [];
    for (var i = 0; i < 32; i++) bank.push([160 + i, 32 + i * 6, 200 - i * 5, 80 + i * 4]);
    g.palLoad(bank);
    g.palSet(200, 255, 64, 32);

    g.clear(1);

    /* 100 rects, some deliberately over the edges so clipping is exercised */
    SEED = 12345;
    for (var r = 0; r < 100; r++) {
      var x = rnd(360) - 20, y = rnd(280) - 20, w = 4 + rnd(40), h = 3 + rnd(30);
      g.rect(x, y, w, h, 16 + rnd(200));
    }

    /* lines, a frame and single pixels */
    g.hline(0, 120, 320, 6);
    g.vline(160, 0, 240, 6);
    g.frame(8, 8, 120, 40, 4);
    g.frame(300, 220, 40, 40, 2);                    // runs off the right and bottom edges
    for (var p = 0; p < 40; p++) g.pixel(p * 8, 4 + (p & 7), 15);
    g.pixel(-5, 100, 15);                            // off target, must not write

    /* a layer copy out of an indexed surface */
    var surf = g.surface(48, 32);
    for (var sy = 0; sy < 32; sy++) {
      for (var sx = 0; sx < 48; sx++) surf.data[sy * 48 + sx] = 16 + ((sx >> 2) + (sy >> 2)) % 40;
    }
    g.layer(surf, 0, 0, 12, 150, 48, 32);
    g.layer(surf, 8, 8, 300, 150, 48, 32);           // clipped by the right edge
    g.layer(surf, 8, 8, -10, 190, 48, 32);           // clipped by the left edge

    /* 20 blits: plain, flipped, remapped, clipped */
    var remap = new Uint8Array(256);
    for (var m = 0; m < 256; m++) remap[m] = (m + 64) & 255;
    var sprA = makeSprite(16, 16, 8, 8, 64, 96);
    var sprB = makeSprite(8, 8, 4, 4, 160, 190);
    SEED = 777;
    for (var b = 0; b < 20; b++) {
      var bx = rnd(340) - 10, by = 30 + rnd(180);
      var spr = (b & 1) ? sprA : sprB;
      g.blit(spr, bx, by, (b & 2) !== 0, (b & 4) ? remap : null);
    }

    /* clip on, draw over everything, clip off */
    g.clip(40, 60, 100, 60);
    g.rect(0, 0, 320, 240, 3);
    g.blit(sprA, 60, 80, false, null);
    g.text("CLIPPED", 44, 64, 1, 1);
    g.clipOff();

    /* text at both scales, plus the empty string through the centred path */
    g.text("SPHINX OF BLACK QUARTZ", 8, 200, 6, 1);
    g.textC("SHIM SCENE", 160, 210, 4, 2);
    g.textR("0123456789 .,:/-!+?", 312, 228, 2, 1);
    g.textC("", 160, 190, 6, 1);                     // width 0, draws nothing
    g.text("ABC", 300, 100, 15, 2);                  // runs off the right edge

    g.palFade(224);
    g.present();

    /* The cover wrapper, drawn the way the shell draws a menu card: it puts its
       own 46 x 40 block straight to the ctx after present. The draw function
       deliberately reaches well outside the card, which the scratch surface must
       contain, because the shell's ctx.clip() cannot stop a putImageData. */
    var coverFn = window.HOCUS.cover(function (cg, cw, ch, ctick) {
      cg.rect(-40, -40, 400, 400, 5);                // must not escape the card
      cg.clear(8);
      cg.frame(0, 0, cw, ch, 2);
      cg.rect(4, 4, cw - 8, 10, 4);
      cg.blit(sprB, 12 + (ctick & 7), 24, false, null);
      cg.blit(sprB, cw - 6, 24, true, remap);        // half off the card
      cg.textC("03", cw >> 1, ch - 10, 6, 1);
    });
    coverFn(ctx, 250, 8, 46, 40, 37, null);
    coverFn(ctx, 250, 52, 46, 40, 37, null);

    return { png: cv.toDataURL("image/png"), hash: window.HOCUS.emu.hashFB() };
  };
})();
