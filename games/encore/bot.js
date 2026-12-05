/* The player that records Encore's tape, Curtain Call's player unchanged. It runs on a laptop and is not
   part of the cartridge.

     node tools/tape.js encore --bot --ticks 9600
     node tools/replay.js encore --write

   Run both after a change to the game's rules. The game has no __bot hook, so
   the tape tool hands this the game's digest: the array stateDigest fills in
   game.js. The names below are places in that array.

   In the first show the bot picks the silk nearest to the spark and puts the
   wand where the spark will leave it towards that silk: the game takes the
   angle from where on the wand the spark lands. So the whole wall comes down,
   which takes about two minutes and twenty seconds. Once the second wall has
   dropped the bot stops steering, and the three lives go. In the second show
   it plays on. The tape then covers a cleared wall, a lost life, the last
   life, the curtain, the saved best score and a second show. */
"use strict";
const MODE = 0, WAND = 2, SPARK = 3, WAITING = 7, LEVEL = 10, SHOWS = 14, WALL = 24;   // places in the digest
const PLAY = 1, COLS = 12, SILKS = 72, WAND_Y = 222;

/* How far off the wand's middle the spark should land, in pixels, to fly from x towards a silk. */
function aim(d, x) {
  let tx = 0, ty = 0, least = 1e9;
  for (let i = 0; i < SILKS; i++) {
    if (!d[WALL + i]) continue;
    const row = (i / COLS) | 0, sx = 28 + (i % COLS) * 24, sy = 37 + row * 10;
    const cost = Math.abs(sx - x) * 8 + (5 - row) * 4;        // the nearest, and a low one sooner than a high one
    if (cost < least) { least = cost; tx = sx; ty = sy; }
  }
  let slope = Math.round(16 * (tx - x) / (WAND_Y - ty));       // the game's own measure: sideways sixteenths per step up
  slope = Math.max(-9, Math.min(9, slope));
  if (slope > -2 && slope < 2) slope = tx < x ? -2 : 2;
  return slope * 2 + 1;
}

module.exports = function (d, t) {
  if (d[MODE] !== PLAY) return t % 120 === 90 ? { press: "start" } : null;   // let the card show, then press Start
  if (d[WAITING] !== 0) return t % 40 === 20 ? { press: "a" } : null;        // the spark is on the wand: launch it
  if (d[SHOWS] === 1 && d[LEVEL] >= 2) return null;                          // let the first show end
  const x = d[SPARK] >> 8;
  const off = x - aim(d, x) - (d[WAND] >> 8);
  if (off > 2) return { hold: "right" };
  if (off < -2) return { hold: "left" };
  return null;
};
