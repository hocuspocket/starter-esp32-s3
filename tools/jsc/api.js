/* jsc: the console API as a cartridge sees it (runtime/console-shim.js), bound to
   the C console (firmware/console/console.h, snd.h, jsc_rt.h).

   Each entry is a call the compiler knows. `c` builds the C from the compiled
   arguments (strings of C); `args` gives each argument's kind:
     i   an integer, wrapped to int32 as the shim's `| 0` does
     s   a string
     spr a sprite (an asset or a struct with w, h, ax, ay, data first)
     ta  a typed array
     any whatever the compiler hands over, as it is
   `coords` names the arguments that are screen x and y, which the compiler
   shifts when the call is made through a menu cover's drawing target.
   `ret` is the result's type: "int", "str", "void", or a special the compiler
   handles itself. `pure` is false for a call with an effect, so the compiler
   can keep two of them in one expression in the JavaScript's order.

   A call that is not here does not compile: add it here, with its C side in the
   console if it has none, rather than working around it in a cartridge. */
"use strict";

const C = "jc";   // the console pointer in generated code

const gfx = {
  clear:   { args: ["i"], c: (a) => `con_clear(${C}, ${a[0]})` },
  rect:    { args: ["i", "i", "i", "i", "i"], coords: [0, 1], c: (a) => `con_rect(${C}, ${a.join(", ")})` },
  frame:   { args: ["i", "i", "i", "i", "i"], coords: [0, 1], c: (a) => `con_frame(${C}, ${a.join(", ")})` },
  hline:   { args: ["i", "i", "i", "i"], coords: [0, 1], c: (a) => `con_hline(${C}, ${a.join(", ")})` },
  vline:   { args: ["i", "i", "i", "i"], coords: [0, 1], c: (a) => `con_vline(${C}, ${a.join(", ")})` },
  pixel:   { args: ["i", "i", "i"], coords: [0, 1], c: (a) => `con_pixel(${C}, ${a.join(", ")})` },
  blit:    { args: ["spr", "i", "i", "i", "any"], opt: 2, coords: [1, 2],
             c: (a) => `con_blit(${C}, (const con_sprite_t *)(${a[0]}), ${a[1]}, ${a[2]}, ${a[3] || "0"}, ${a[4] || "NULL"})` },
  text:    { args: ["s", "i", "i", "i", "i"], coords: [1, 2], c: (a) => `con_text(${C}, ${a.join(", ")})` },
  textC:   { args: ["s", "i", "i", "i", "i"], coords: [1, 2], c: (a) => `con_text_c(${C}, ${a.join(", ")})` },
  textR:   { args: ["s", "i", "i", "i", "i"], coords: [1, 2], c: (a) => `con_text_r(${C}, ${a.join(", ")})` },
  textW:   { args: ["s", "i"], ret: "int", pure: true, c: (a) => `con_text_w(${C}, ${a[0]}, ${a[1]})` },
  clip:    { args: ["i", "i", "i", "i"], coords: [0, 1], c: (a) => `con_clip(${C}, ${a.join(", ")})` },
  clipOff: { args: [], c: () => `con_clip_off(${C})` },
  palSet:  { args: ["i", "i", "i", "i"], c: (a) => `con_pal_set(${C}, ${a.join(", ")})` },
  palLoad: { args: ["ta"], c: (a) => `con_pal_load(${C}, ${a[0]})` },
  palFade: { args: ["i"], c: (a) => `con_pal_fade(${C}, ${a[0]})` },
  present: { args: [], drop: true },
  surface: { special: "surface" },
  layer:   { special: "layer" }
};

const snd = {
  note:        { args: ["i", "i", "i", "i", "i"], c: (a) => `snd_note(${a.join(", ")})` },
  seq:         { special: "seq" },
  engine:      { args: ["i", "i", "i", "i"], c: (a) => `snd_engine(${a.join(", ")})` },
  silence:     { args: ["i"], c: (a) => `snd_silence(${a[0]})` },
  music:       { args: ["s"], c: (a) => `snd_music(${a[0]})` },
  musicStop:   { args: ["i"], c: (a) => `snd_music_stop(${a[0]})` },
  musicPause:  { args: [], c: () => `snd_music_pause()` },
  musicResume: { args: [], c: () => `snd_music_resume()` },
  tick:        { args: [], drop: true },       // the shell ticks the sound after each update
  setMuted:    { args: ["any"], drop: true },
  poke:        { args: [], drop: true }
};

const fx = {
  mul:   { args: ["i", "i"], ret: "int", pure: true, c: (a) => `fx_mul(${a[0]}, ${a[1]})` },
  div:   { args: ["i", "i"], ret: "int", pure: true, c: (a) => `fx_div(${a[0]}, ${a[1]})` },
  floor: { args: ["i"], ret: "int", pure: true, c: (a) => `fx_floor(${a[0]})` },
  sin:   { args: ["i"], ret: "int", pure: true, c: (a) => `fx_sin(${a[0]})` },
  cos:   { args: ["i"], ret: "int", pure: true, c: (a) => `fx_cos(${a[0]})` },
  abs:   { args: ["i"], ret: "int", pure: true, c: (a) => `fx_abs(${a[0]})` },
  clamp: { args: ["i", "i", "i"], ret: "int", pure: true, c: (a) => `fx_clamp(${a.join(", ")})` },
  sign:  { args: ["i"], ret: "int", pure: true, c: (a) => `jsc_sign(${a[0]})` },
  asr:   { args: ["i", "i"], ret: "int", pure: true, c: (a) => `(${a[0]} >> (${a[1]} & 31))` },
  dist:  { args: ["i", "i"], ret: "int", pure: true, c: (a) => `fx_dist(${a[0]}, ${a[1]})` }
};
const fxConst = { ONE: 256 };

const rng = {
  seed:    { args: ["u"], c: (a) => `con_seed(${C}, ${a[0]})` },
  next:    { args: [], ret: "int64", c: () => `((int64_t)con_next(${C}))` },
  range:   { args: ["i"], ret: "int", c: (a) => `con_range(${C}, ${a[0]})` },
  between: { args: ["i", "i"], ret: "int", c: (a) => `con_between(${C}, ${a[0]}, ${a[1]})` }
};

/* the ten buttons, in the console's enum */
const BUTTONS = { up: "BTN_UP", down: "BTN_DOWN", left: "BTN_LEFT", right: "BTN_RIGHT", a: "BTN_A", b: "BTN_B",
  c: "BTN_C", start: "BTN_START", select: "BTN_SELECT", d: "BTN_D" };
const input = {
  take: { args: ["btn"], ret: "int", c: (a) => `con_take(${C}, ${a[0]})` },
  peek: { args: ["btn"], ret: "int", pure: true, c: (a) => `con_peek(${C}, ${a[0]})` }
};
const held = (name) => `((${C}->held & BTN_BIT(${BUTTONS[name]})) != 0)`;

/* the save blob: read hands back a copy, write copies it in and commits, as the shim does */
const save = {
  read:  { args: [], ret: "save", c: () => `jsc_save_read(${C})` },
  write: { args: ["ta"], c: (a) => `jsc_save_write(${C}, ${a[0]})` }
};

const con = {
  arg: { args: ["s"], ret: "str", pure: true, c: (a) => `con_arg(${a[0]})` }
  // con.dev is a property: con_dev()
};

/* the registration's hooks and the closure's chrome that have no C side */
const DROP_HOOKS = ["setMuted", "destroy", "gesture", "key", "__bot", "stateDigest"];

module.exports = { C, gfx, snd, fx, fxConst, rng, input, held, BUTTONS, save, con, DROP_HOOKS };
