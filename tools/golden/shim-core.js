/* Runtime checks for the parts of runtime/console-shim.js that a picture cannot
   show: the chip schedule, the stream element, the generator, 24.8 arithmetic,
   the save blob and the dev flag. Injected into index.html by shim-check.js.
   This is a test harness, not cartridge code: it may touch document and window. */
(function () {
  "use strict";

  window.__HOCUS_CORE = function () {
    var fails = [], passes = 0;
    function ok(cond, what) { if (cond) passes++; else fails.push(what); }
    function eq(got, want, what) { ok(got === want, what + ": want " + want + ", got " + got); }

    /* count oscillators as they are created, and record the tick each one fired on */
    var fired = [];
    var A = window.AudioContext || window.webkitAudioContext;
    var realCreate = A.prototype.createOscillator;
    var realBuffer = A.prototype.createBufferSource;
    var con = null;
    A.prototype.createOscillator = function () {
      if (con) fired.push(con.tick);
      return realCreate.apply(this, arguments);
    };
    A.prototype.createBufferSource = function () {
      if (con) fired.push(con.tick);
      return realBuffer.apply(this, arguments);
    };

    var cv = document.createElement("canvas");
    cv.width = 320; cv.height = 240;
    con = window.HOCUS({ ctx: cv.getContext("2d", { alpha: false }), W: 320, H: 240, input: null, base: "" });

    /* ---- the blit anchor ----
       x and y are the anchor, not the top left, and under flipX the anchor
       mirrors with the sprite. A car whose ax is 8 in a 16 wide box therefore
       sits on its own centre whichever way it faces. Decided once, by the lead,
       and asserted here so it cannot drift from what the tool emits. */
    var probe = { w: 4, h: 3, ax: 1, ay: 1, data: new Uint8Array([0, 0, 0, 0, 0, 7, 9, 0, 0, 0, 0, 0]) };
    var fb = window.HOCUS.emu.fb();
    con.gfx.clear(0);
    con.gfx.blit(probe, 40, 20, false, null);
    eq(fb[20 * 320 + 40], 7, "the anchor pixel lands on x, y");
    eq(fb[20 * 320 + 41], 9, "its right neighbour lands to the right");
    con.gfx.clear(0);
    con.gfx.blit(probe, 40, 20, true, null);
    eq(fb[20 * 320 + 40], 7, "flipped, the anchor pixel still lands on x, y");
    eq(fb[20 * 320 + 39], 9, "flipped, its neighbour lands to the left");
    con.gfx.clear(0);

    /* ---- the surface, pinned ----
       The sharpest objection to this whole approach is that a working shim
       becomes the spec by default. The least it can do is refuse to grow
       quietly: this list is the console's operations plus the named emulator
       only calls, and anything added or renamed fails here until the list and
       docs/CONSOLE-SPEC.md are updated together. */
    var SURFACE = {
      gfx: ["clear", "rect", "frame", "hline", "vline", "pixel", "blit", "shade", "layer",
            "text", "textC", "textR", "textW", "clip", "clipOff", "surface",
            "palSet", "palLoad", "palFade", "present"],
      snd: ["note", "seq", "engine", "silence", "music", "musicStop", "musicPause",
            "musicResume", "poke", "setMuted", "tick"],
      rng: ["seed", "next", "range", "between", "state"],
      fx: ["mul", "div", "floor", "sin", "cos", "abs", "clamp", "sign", "asr", "dist"],
      save: ["read", "write"]
    };
    var TOP = ["gfx", "snd", "rng", "fx", "save", "input", "dev", "arg", "tick", "teardown"];
    for (var g in SURFACE) {
      if (!Object.prototype.hasOwnProperty.call(SURFACE, g)) continue;
      var group = con[g], want = SURFACE[g];
      ok(group && typeof group === "object", "con." + g + " exists");
      if (!group) continue;
      for (i = 0; i < want.length; i++) ok(typeof group[want[i]] === "function", "con." + g + "." + want[i] + " is a function");
      if (g === "fx") continue;                 // fx carries the ONE constant, checked just below
      var extra = Object.keys(group).filter(function (k) { return want.indexOf(k) < 0; });
      ok(extra.length === 0, "con." + g + " exposes nothing beyond the plan: extra " + extra.join(", "));
    }
    ok(con.fx.ONE === 256, "con.fx.ONE is the unit constant");
    var fxExtra = Object.keys(con.fx).filter(function (k) { return k !== "ONE" && SURFACE.fx.indexOf(k) < 0; });
    ok(fxExtra.length === 0, "con.fx exposes nothing beyond the plan: extra " + fxExtra.join(", "));
    var topExtra = Object.keys(con).filter(function (k) { return TOP.indexOf(k) < 0; });
    ok(topExtra.length === 0, "con exposes nothing beyond the plan: extra " + topExtra.join(", "));
    ok(typeof window.HOCUS.cover === "function", "HOCUS.cover exists");
    ok(typeof window.HOCUS.run === "function", "HOCUS.run exists");

    /* ---- the generator repeats ---- */
    var a = [], b = [];
    con.rng.seed(1);
    for (var i = 0; i < 20; i++) a.push(con.rng.next());
    con.rng.seed(1);
    for (i = 0; i < 20; i++) b.push(con.rng.next());
    eq(a.join(","), b.join(","), "seed 1 repeats its first 20 values");
    con.rng.seed(2);
    var c2 = [];
    for (i = 0; i < 20; i++) c2.push(con.rng.next());
    ok(c2.join(",") !== a.join(","), "a different seed gives a different stream");
    ok(a.every(function (v) { return v >= 0 && v <= 4294967295 && (v | 0) === (v | 0); }), "next() stays in uint32");
    con.rng.seed(7);
    var lo = 1e9, hi = -1, bad = 0;
    for (i = 0; i < 4000; i++) { var r = con.rng.range(10); if (r < 0 || r > 9) bad++; if (r < lo) lo = r; if (r > hi) hi = r; }
    eq(bad, 0, "range(10) stays inside 0 to 9");
    ok(lo === 0 && hi === 9, "range(10) reaches both ends, got " + lo + " to " + hi);
    for (i = 0; i < 500; i++) { var t = con.rng.between(5, 9); if (t < 5 || t > 8) bad++; }
    eq(bad, 0, "between(5, 9) is inclusive low and exclusive high");
    eq(con.rng.range(1), 0, "range(1) is always 0");

    /* ---- 24.8 ---- */
    var fx = con.fx;
    eq(fx.ONE, 256, "ONE");
    eq(fx.mul(fx.ONE, 1234), 1234, "mul by ONE is identity");
    eq(fx.div(1234, fx.ONE), 1234, "div by ONE is identity");
    eq(fx.mul(512, 512), 1024, "mul(2.0, 2.0) is 4.0");
    eq(fx.floor(-257), -2, "floor is a shift and floors negatives");
    eq(fx.div(7, 0), 0, "div by zero returns 0 rather than throwing");
    eq(fx.sin(0), 0, "sin(0)");
    eq(fx.sin(64), 256, "sin(64)");
    eq(fx.cos(0), 256, "cos(0)");
    eq(fx.cos(64), 0, "cos(64)");
    var anti = 0, unit = 0;
    for (i = 0; i < 256; i++) {
      if (fx.sin(i) !== -fx.sin((i + 128) & 255)) anti++;
      var m = fx.sin(i) * fx.sin(i) + fx.cos(i) * fx.cos(i);
      if (Math.abs(m - 65536) > 1311) unit++;                 // 2 percent of ONE squared
    }
    eq(anti, 0, "sin(a) is -sin(a + 128) at every entry");
    eq(unit, 0, "sin squared plus cos squared is within 2 percent of ONE squared");
    eq(fx.asr(-9, 1), -5, "asr floors on negatives");
    eq(fx.abs(-3), 3, "abs");
    eq(fx.clamp(300, 0, 256), 256, "clamp high");
    eq(fx.clamp(-1, 0, 256), 0, "clamp low");
    eq(fx.sign(-4) + fx.sign(0) + fx.sign(9), 0, "sign");
    eq(fx.dist(0, 0), 0, "dist of nothing");
    var worst = 0;
    con.rng.seed(99);
    for (i = 0; i < 1000; i++) {
      var dx = con.rng.range(2000) - 1000, dy = con.rng.range(2000) - 1000;
      var got = fx.dist(dx, dy), real = Math.sqrt(dx * dx + dy * dy);
      if (got < 0) bad++;
      if (real > 0) worst = Math.max(worst, Math.abs(got - real) / real);
    }
    eq(bad, 0, "dist is never negative");
    ok(worst < 0.12, "dist is within 12 percent over 1000 vectors, worst " + Math.round(worst * 1000) / 10 + " percent");

    /* ---- the save blob ---- */
    var blob = con.save.read();
    eq(blob.length, 256, "save is 256 bytes");
    var out = new Uint8Array(256);
    for (i = 0; i < 256; i++) out[i] = (i * 7) & 255;
    con.save.write(out);
    var back = con.save.read();
    var same = true;
    for (i = 0; i < 256; i++) if (back[i] !== out[i]) same = false;
    ok(same, "save round trips all 256 bytes");
    con.save.write(new Uint8Array([1, 2, 3]));
    back = con.save.read();
    ok(back[0] === 1 && back[2] === 3 && back[3] === 0, "a short write clears the rest of the blob");

    /* ---- the dev flag ---- */
    ok(con.dev === true, "con.dev is true under ?dev, got " + con.dev);

    /* ---- three notes, scheduled in ticks, drained by con.snd.tick() ---- */
    var before = fired.length;
    con.snd.seq([[2, 0, 440, 8, 200, 1], [6, 1, 554, 8, 200, 1], [6, 2, 659, 12, 200, 2]]);
    eq(window.HOCUS.emu.audio().pending, 3, "three rows are pending");
    for (i = 0; i < 30; i++) con.snd.tick();
    eq(window.HOCUS.emu.audio().pending, 0, "the schedule drained");
    var seqFires = fired.slice(before);
    eq(seqFires.length, 3, "three notes sounded");
    eq(seqFires.join(","), "2,8,14", "the notes fired on the ticks the deltas asked for");
    eq(con.tick, 30, "con.tick counted every update");

    /* a channel is monophonic and silence() cuts whatever is on it */
    con.snd.note(0, 440, 120, 200, 0);
    ok(window.HOCUS.emu.audio().voices[0], "a note holds channel 0");
    con.snd.silence(0);
    eq(window.HOCUS.emu.audio().voices[0], false, "silence cuts a sounding note, not only the engine voice");
    con.snd.engine(1, 200, 160, 1);
    ok(window.HOCUS.emu.audio().voices[1], "engine holds channel 1");
    con.snd.note(1, 300, 6, 120, 1);
    con.snd.silence(1);
    eq(window.HOCUS.emu.audio().voices[1], false, "a note over an engine voice is still cut by silence");

    /* the channel map from the plan: two pulse, one triangle, one noise. A
       cartridge writes its effect tables against these, so a bump written for
       the noise channel has to come out as noise and not as a low pulse. */
    con.snd.note(0, 440, 30, 200, 0);
    con.snd.note(1, 550, 30, 200, 0);
    con.snd.note(2, 660, 30, 200, 0);
    con.snd.note(3, 220, 30, 200, 1);
    eq(window.HOCUS.emu.audio().kinds.join(","), "pulse,pulse,triangle,noise", "channels 0 and 1 are pulse, 2 is a triangle, 3 is noise");
    for (i = 0; i < 4; i++) con.snd.silence(i);
    eq(window.HOCUS.emu.audio().kinds.join(","), "none,none,none,none", "silence cuts every kind of voice");

    /* noise is pitchless, so its note frequency sets how coarse it is, and it
       must not throw when a cartridge sends it one */
    con.snd.note(3, 40, 10, 180, 1);
    ok(window.HOCUS.emu.audio().voices[3], "a low noise note sounds");
    con.snd.note(3, 3000, 10, 180, 1);
    ok(window.HOCUS.emu.audio().voices[3], "a high noise note sounds");
    con.snd.silence(3);

    /* the engine voice is one node, retuned and not rebuilt */
    before = fired.length;
    for (i = 0; i < 20; i++) { con.snd.engine(0, 120 + i * 4, 180, 1); con.snd.tick(); }
    eq(fired.length - before, 1, "20 ticks of engine() on a pulse channel build one node");
    eq(window.HOCUS.emu.audio().kinds[0], "pulse", "the engine voice is a pulse");
    con.snd.silence(0);
    before = fired.length;
    for (i = 0; i < 20; i++) { con.snd.engine(3, 120 + i * 4, 180, 1); con.snd.tick(); }
    eq(fired.length - before, 1, "20 ticks of engine() on the noise channel build one node");
    eq(window.HOCUS.emu.audio().kinds[3], "noise", "a sustained noise voice stays noise");
    con.snd.silence(3);

    /* ---- the stream channel is one detached element ---- */
    con.snd.music("audio/menu.mp3");
    return new Promise(function (resolve) {
      var waited = 0;
      function settle() {
        var st = window.HOCUS.emu.audio();
        if (!st.playing && waited < 120) { waited++; con.snd.tick(); setTimeout(settle, 25); return; }
        ok(st.playing, "the stream is playing");
        ok(/audio\/menu\.mp3$/.test(st.src), "the stream resolved against api.base, got " + st.src);
        eq(document.querySelectorAll("audio").length, 0, "no audio element is in the document while music plays");
        eq(st.attached, false, "the stream element has no parent node");
        con.snd.setMuted(true);
        eq(window.HOCUS.emu.audio().playing, false, "mute stops the stream");
        con.snd.setMuted(false);
        con.teardown();
        var after = window.HOCUS.emu.audio();
        eq(after.playing, false, "teardown stops the stream");
        eq(after.pending, 0, "teardown clears the schedule");
        eq(after.voices.join(","), "false,false,false,false", "teardown silences all four channels");
        eq(document.querySelectorAll("audio").length, 0, "still no audio element after teardown");
        var saved = con.save.read();
        ok(saved[0] === 1, "teardown leaves the save blob alone");
        A.prototype.createOscillator = realCreate;
        A.prototype.createBufferSource = realBuffer;
        resolve({ passes: passes, fails: fails });
      }
      settle();
    });
  };
})();
