/* A cartridge for tools/jsc/test: no game, every rule the compiler must keep, fed
   random numbers each tick and folded into the digest, so node and the C can be held
   to each other. Its draw puts strings and sprites on the screen for the pixel hash. */
(function () {
  "use strict";
  if (typeof HOCUS !== "function" || typeof JSC_TEST_ASSETS === "undefined") return;
  const A = JSC_TEST_ASSETS, LIM = A.lim;
  const N = 8, BIGK = 2654435761, MAN = ["JSC TEST", "EVERY RULE, EVERY TICK"];
  const ROWS = [[0, 1, 440, 4, 100, 1], [4, 1, 660, 4, 100, 1]];
  const NAMES = ["ZERO", "ONE", "TWO"];
  function mix(a, b) { return (a * b) >> 7; }
  function wrapAdd(a, b) { return (a + b) | 0; }
  function ushr(a, n) { return (a >>> n) & 0x7fffffff; }   // masked inside: a value past 2^31 never reaches an int32
  function pick(t, i) { return t[i % t.length]; }
  ROM.register({
    id: "jsc-test", title: "JSC TEST", tagline: "a test", blurb: "Not a game.",
    create: function (api) {
      const con = HOCUS(api);
      const gfx = con.gfx, rng = con.rng, fx = con.fx, snd = con.snd;
      const S = { t: 0, a: 0, b: 0, c: 0, d: 0, e: 0, f: 0, g: 0, h: 0, s: 0, word: 0, flag: false };
      const pool = []; for (let i = 0; i < N; i++) pool.push({ alive: false, x: 0, v: 0 });
      const u8 = new Uint8Array(16), i16 = new Int16Array(16), i32 = new Int32Array(16), plain = [0, 0, 0, 0];
      const grow = []; for (let k = 2; k < 11; k += 3) grow.push(k * 7);
      const DIG = new Int32Array(24);
      let last = "";
      rng.seed(12345);
      function r16() { return rng.range(65536) - 32768; }
      function spawn(x) {
        let p = null;
        for (let i = 0; i < N && !p; i++) if (!pool[i].alive) p = pool[i];
        if (!p) return -1;
        p.alive = true; p.x = x; p.v = x & 7;
        return x & 7;
      }
      function nested(k) {
        const base = k * 3;
        function inner(m) { return base + m; }
        return inner(5) + inner(-2);
      }
      function update() {
        S.t++;
        const a = rng.range(1 << 30) - (1 << 29), b = r16(), c = rng.range(31);
        S.a = (a * b) >> 16;                        // a product past 2^31, then ToInt32
        S.b = (a << c) ^ (b >> c);                  // shifts by a count from the generator
        S.c = ushr(a, c);
        S.d = (a % 1000) + (b % 7);                 // % keeps the dividend's sign
        S.e = mix(b, b) + wrapAdd(a, a);
        S.f = fx.div(a >> 8, (b | 1)) + fx.mul(b, c) + fx.dist(b, a >> 12) + fx.abs(b) + fx.clamp(b, -100, 100);
        S.g = rng.range(100) - rng.range(100);      // two draws: their order is the JavaScript's
        S.h = (S.t * BIGK) >>> 0 > 2147483647 ? 1 : 0;
        u8[S.t & 15] = a; i16[S.t & 15] = a; i32[S.t & 15] = a * 3;
        plain[S.t & 3] = (b * 11) >> 2;
        S.s = (u8[(S.t + 5) & 15] + i16[(S.t + 9) & 15]) ^ i32[(S.t + 3) & 15];
        S.word = (S.t >> 4) % NAMES.length;
        S.flag = b > 0 && c < 16;
        const k = spawn(b & 255);
        if (k < 0 || (S.t & 63) === 0) for (let i = 0; i < N; i++) pool[i].alive = false;
        last = S.flag ? NAMES[S.word] : (A.words[S.word] || "");
        if ((S.t % 90) === 0) snd.seq(ROWS);
        S.e += nested(c) + pick(A.table, S.t) + grow[S.t % grow.length] + plain[(S.t + 1) & 3];
        S.e += A.rows[S.t % 3][1] + LIM.lo * LIM.hi;
      }
      function draw() {
        gfx.clear(1);
        gfx.text("T " + S.t + " A " + S.a + " " + last, 2, 2, 3, 1);
        gfx.text(A.lim.name + (S.flag ? " ON" : " OFF") + " " + (S.b >> 20), 2, 12, 4, 1);
        gfx.blit(A.spr, 20 + (S.t & 31), 40, false);
        gfx.blit(A.sprs[S.t & 1], 60, 40 + (S.c & 15), (S.t & 2) === 2);
        for (let i = 0; i < N; i++) if (pool[i].alive) gfx.rect(100 + i * 9, 60, 8, 1 + (pool[i].v & 7), 5);
      }
      function stateDigest() {
        DIG[0] = S.t; DIG[1] = S.a; DIG[2] = S.b; DIG[3] = S.c; DIG[4] = S.d; DIG[5] = S.e; DIG[6] = S.f; DIG[7] = S.g;
        DIG[8] = S.h; DIG[9] = S.s; DIG[10] = S.word; DIG[11] = S.flag ? 1 : 0;
        let alive = 0;
        for (let i = 0; i < N; i++) if (pool[i].alive) alive |= 1 << i;
        DIG[12] = alive; DIG[13] = u8[3]; DIG[14] = i16[7]; DIG[15] = i32[11]; DIG[16] = plain[2]; DIG[17] = grow.length;
        DIG[18] = last.length; DIG[19] = MAN.length; DIG[20] = nested(4); DIG[21] = BIGK >>> 4; DIG[22] = 0; DIG[23] = 0;
        return DIG;
      }
      function stats() { return { t: S.t, a: S.a }; }
      return HOCUS.run({ update: update, draw: draw, stateDigest: stateDigest }, stateDigest, stats);
    }
  });
})();
