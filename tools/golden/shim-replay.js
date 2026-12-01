/* Checks the shim's replay mode without any cartridge: a synthetic game stands
   in for one, so the batching, the input feed, the two hash streams and the
   draw-skip path are proven here and not only through a cartridge.
   Injected into index.html by shim-check.js. Test harness, not cartridge code. */
(function () {
  "use strict";

  var KEY = { up: 0, down: 1, left: 2, right: 3, a: 4, b: 5, c: 6, start: 7, select: 8, d: 9 };

  /* A tape that holds A throughout, steers right for a stretch, and taps START
     on tick 5 so the 8 tick press buffer is exercised. D, the button appended
     to the tape at bit 9, is held for seven ticks and tapped once. */
  function tape(n) {
    var out = [];
    for (var t = 0; t < n; t++) {
      var held = 1 << KEY.a;
      if (t >= 10 && t < 20) held |= 1 << KEY.right;
      if (t >= 30 && t < 37) held |= 1 << KEY.d;
      var take = (t === 5) ? (1 << KEY.start) : (t === 50) ? (1 << KEY.d) : 0;
      out.push(held | (take << 16));
    }
    return out;
  }

  /* The synthetic cartridge. Integer state, one rng draw per tick, and a draw()
     that reads state and writes pixels but never the other way round. */
  function makeGame(con, tune) {
    var S = { x: 0, y: 0, n: 0, taps: 0, rightTicks: 0, throttle: 0, dTicks: 0, dTaps: 0, cOrSelect: 0 };
    con.rng.seed(4242);
    return {
      game: {
        update: function () {
          S.n++;
          if (con.input.held.a) { S.x += tune; S.throttle++; }
          if (con.input.held.right) { S.y += 3; S.rightTicks++; }
          if (con.input.take("start")) S.taps++;
          if (con.input.held.d) S.dTicks++;
          if (con.input.take("d")) S.dTaps++;
          if (con.input.held.c || con.input.held.select) S.cOrSelect++;
          S.x += con.rng.range(4);
          con.snd.tick();
        },
        draw: function () {
          var g = con.gfx;
          g.clear(1);
          g.rect((S.x >> 4) % 300, (S.y >> 2) % 220, 12, 9, 4);
          g.text("N " + S.n, 4, 4, 6, 1);
          g.present();
        },
        setMuted: function () {},
        destroy: function () { con.teardown(); },
        gesture: function () {},
        key: function () {}
      },
      digest: function (out) {
        var i = 0;
        out[i++] = S.x; out[i++] = S.y; out[i++] = S.n;
        out[i++] = S.taps; out[i++] = S.rightTicks; out[i++] = S.throttle;
        out[i++] = S.dTicks; out[i++] = S.dTaps;
        return i;
      },
      state: S
    };
  }

  window.__HOCUS_REPLAY_TEST = function () {
    var fails = [], passes = 0;
    function ok(c, what) { if (c) passes++; else fails.push(what); }
    function eq(got, want, what) { ok(got === want, what + ": want " + want + ", got " + got); }
    function listEq(a, b, what) {
      if (a.length !== b.length) { fails.push(what + ": lengths " + a.length + " and " + b.length); return; }
      for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) { fails.push(what + ": first difference at index " + i); return; }
      passes++;
    }

    var cv = document.createElement("canvas");
    cv.width = 320; cv.height = 240;
    var ctx = cv.getContext("2d", { alpha: false });
    var TICKS = 96, BATCH = 8;

    function run(cfg, tune) {
      window.__HOCUS_REPLAY = cfg;
      var con = window.HOCUS({ ctx: ctx, W: 320, H: 240, input: null, base: "" });
      var capturedInput = con.input; // Cartridges may cache this during create().
      var made = makeGame(con, tune === undefined ? 5 : tune);
      var wrapped = window.HOCUS.run(made.game, made.digest);
      var calls = 0;
      while (!window.__HOCUS_REPLAY_OUT.done && calls < 1000) { wrapped.update(); calls++; }
      var out = window.__HOCUS_REPLAY_OUT;
      return {
        calls: calls, ticks: out.ticks, pix: out.pix.slice(), state: out.state.slice(),
        pixRoll: out.pixRoll, stateRoll: out.stateRoll, s: made.state, wrapped: wrapped, con: con, capturedInput: capturedInput
      };
    }
    function cfg(over) {
      var c = { on: true, seed: 7, ticks: tape(TICKS), batch: BATCH, sample: 1, drawEvery: 1, limit: TICKS };
      for (var k in over) if (Object.prototype.hasOwnProperty.call(over, k)) c[k] = over[k];
      return c;
    }

    /* ---- the batch runs whole sub-ticks and stops at the limit ---- */
    var a = run(cfg());
    ok(a.capturedInput && a.capturedInput === a.con.input, "the replay pad exists during create and keeps its identity after HOCUS.run");
    eq(a.ticks, TICKS, "the replay ran every tick");
    eq(a.calls, TICKS / BATCH, "the shell was called once per batch of " + BATCH);
    eq(a.pix.length, TICKS, "one framebuffer hash per sub-tick");
    eq(a.state.length, TICKS, "one state hash per sub-tick");
    ok(a.pix[0] !== a.pix[TICKS - 1], "the picture changed over the run");

    /* ---- the tape reached the game ---- */
    eq(a.s.throttle, TICKS, "A was held on every tick of the tape");
    eq(a.s.rightTicks, 10, "right was held for exactly the ten ticks the tape asks for");
    eq(a.s.taps, 1, "the take bitmask fired once, not once per tick of the 8 tick buffer");
    eq(a.s.dTicks, 7, "D (held bit 9) was held for exactly the seven ticks the tape asks for");
    eq(a.s.dTaps, 1, "D's take (bit 25) fired once");
    eq(a.s.cOrSelect, 0, "D's bits never reached C or Select");

    /* ---- the same tape twice is the same run ---- */
    var b = run(cfg());
    listEq(a.state, b.state, "state list repeats");
    listEq(a.pix, b.pix, "pixel list repeats");
    eq(b.stateRoll, a.stateRoll, "state roll repeats");
    eq(b.pixRoll, a.pixRoll, "pixel roll repeats");

    /* ---- the batch size is not part of the answer ---- */
    var c = run(cfg({ batch: 1 }));
    listEq(a.state, c.state, "state list does not depend on the batch size");
    listEq(a.pix, c.pix, "pixel list does not depend on the batch size");
    eq(c.calls, TICKS, "a batch of 1 is one shell call per tick");

    /* ---- draw() is pure with respect to game state ---- */
    var d = run(cfg({ drawEvery: 0, sample: 12 }));
    eq(d.state.length, TICKS / 12, "sampling thins the state list");
    eq(d.pix.length, TICKS / 12, "with drawing skipped the pixel list holds the sample points only");
    eq(d.stateRoll, a.stateRoll, "the state roll is identical with drawing skipped, which licenses the gp-check skip");
    var thinned = [];
    for (var i = 0; i < TICKS; i += 12) thinned.push(a.state[i]);
    listEq(thinned, d.state, "the sampled state hashes match the full run at the same ticks");

    /* ---- both digest shapes are accepted ----
       Fill the shim's array and return a count, or return your own array. The
       cartridge uses the second shape; the plan described the first. */
    var own = new Int32Array(6);
    function digestByReturn(out) {
      own[0] = 1; own[1] = 2; own[2] = 3; own[3] = 4; own[4] = 5; own[5] = 6;
      return own;
    }
    window.__HOCUS_REPLAY = cfg();
    var conX = window.HOCUS({ ctx: ctx, W: 320, H: 240, input: null, base: "" });
    var madeX = makeGame(conX, 5);
    var wrapX = window.HOCUS.run(madeX.game, digestByReturn);
    while (!window.__HOCUS_REPLAY_OUT.done) wrapX.update();
    ok(window.__HOCUS_REPLAY_OUT.state.length === TICKS, "a digest that returns its own array is hashed too");
    ok(window.__HOCUS_REPLAY_OUT.stateRoll !== 0, "the returned array reached the hash");

    /* ---- a tuning change moves the state, and the pixels with it ---- */
    var e = run(cfg(), 6);
    ok(e.stateRoll !== a.stateRoll, "changing one tuning constant changes the state hashes");
    ok(e.pixRoll !== a.pixRoll, "changing one tuning constant changes the picture");

    /* ---- normal play is untouched ---- */
    window.__HOCUS_REPLAY = null;
    var con = window.HOCUS({ ctx: ctx, W: 320, H: 240, input: { held: {}, take: function () { return false; } }, base: "" });
    var plain = makeGame(con, 5);
    ok(window.HOCUS.run(plain.game, plain.digest) === plain.game, "outside replay HOCUS.run hands the game object straight back");

    /* ---- no audio was built ---- */
    eq(document.querySelectorAll("audio").length, 0, "a replay leaves no audio element behind");
    eq(window.HOCUS.emu.audio().context, "none", "a replay builds no audio context at all");

    return { passes: passes, fails: fails };
  };
})();
