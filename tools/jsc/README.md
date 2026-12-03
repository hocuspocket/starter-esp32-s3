# jsc, the cartridge compiler

jsc turns a cartridge's `games/<id>/game.js` and its assets into C for the console: the game as one `.c` file, its assets as structs and data, and the `cart_t` the shell launches. JavaScript stays the source. The C is generated and never edited.

```
npm run jsc -- scarf-trick          write firmware/cartridges/scarf-trick/
npm run jsc -- scarf-trick --out D  write somewhere else
npm run jsc -- --all                write every cartridge listed in hocus.json
npm run jsc -- --check-all          compile every listed cartridge and write nothing; C behind its game.js is a
                                    warning, and --strict makes it a failure (npm test uses --strict)
node tools/jsc/data.js scarf-trick  the game's data: its asset globals and snapshot values, as JSON
npm run jsc -- scarf-trick --data F compile from that data, running nothing of the game's
node tools/jsc/test/run.js          the compiler's own tests (npm test)
```

After changing a cartridge: run `npm run jsc -- <id>`, then its replay (`node tools/replay.js <id>`, which builds the C twice, the second time with `-DJSC_CHECK`, the build that stops on an int32 overflow), then `./build.sh <board> build` in `firmware/`. Commit the regenerated C with the change: `npm test` fails while the C is behind its `game.js`, as it does on a compile error.

## Files

| file | what it does |
|---|---|
| `cli.js` | asks `tools/carts.js` for the cartridge's settings, runs the asset walker and the compiler, writes or checks the files |
| `assets.js` | loads the asset scripts in a vm, as the emulator does, and writes them as C structs and `const` data |
| `compile.js` | the game: skeleton, scopes and lifting, the type fixpoint, C emission |
| `snapshot.js` | runs the game's set-up at compile time and keeps its constants; `wantedKeys` finds which, from the parsed program alone |
| `data.js` | the game data: what the asset scripts and the snapshot produced, written as JSON and read back as hostile input |
| `types.js` | the type lattice both of them use |
| `api.js` | the console API binding table: each shim call and its C |
| `host/replay_main.c` | the generic replay harness, built per cartridge with `-DCART=... -DCART_H=... -DSTATS=...` |
| `test/` | the fixture cartridge and the tests |
| `firmware/console/jsc_rt.[ch]` | the runtime generated code links against: integer rules, `jsc_fmt`, the save blob |

## A cartridge's settings

Every setting follows from the cartridge's id; `tools/carts.js` works them out. A game that needs a different one names it under `build` in `games/<id>/cart.json`, for example `"build": { "capacity": { "shots": 64 } }`.

| key | meaning |
|---|---|
| `source` | the `game.js` |
| `assets`, `assetGlobals` | the asset scripts in load order, and each global they define with the `.c` file it goes into |
| `prefix` | C prefix for struct names (`st`: `struct st_spr`, `struct stg_S`) |
| `out`, `game`, `header`, `symbol` | where the files go, and the `cart_t`'s name |
| `manual` | the module const holding the HOW TO PLAY lines |
| `capacity` | for an array that grows by `push` where jsc cannot count how far: its capacity. Without one it gets 16, and every push past it stops the cartridge with the array's name, in every build |
| `defaultCapacity` | that 16, for the whole cartridge |
| `objectRing` | how many objects one `return { ... }` keeps alive before reusing the oldest; 16 by default |
| `screenSurface` | a 320 x 240 `gfx.surface` laid whole at 0, 0 is the framebuffer itself, which saves a 77 KB copy a frame. The host replay is what proves this is safe for a given game. |
| `verify` | the command that holds this cartridge's C to its golden replay, run by `npm run firmware` |
| `bigArray` | typed arrays of this many bytes or more go to big memory (PSRAM); 4096 by default |

A `capacity` below the number of elements the array starts with is refused.

**Strict settings** are for building a game whose author is not trusted, as the catalogue's verified build does (`npm run jsc -- <id> --strict-settings`, `npm run carts -- --check --strict`). Every name and path comes from the id. The prefix is the whole id with two underscores (`scarf_trick__`), so no two games can share one. From `build` only these keys are taken, and anything else is refused by name:

| key | allowed |
|---|---|
| `capacity` | array names to whole numbers from 1 to 65536 |
| `defaultCapacity` | 1 to 4096 |
| `bigArray` | 64 to 1048576 |
| `objectRing` | 1 to 1024 |
| `screenSurface` | true or false |

`tools/strict-check.js` holds this to account in `npm test`, and builds and replays both sample games in strict mode.

**Game data.** jsc runs two things of the author's in node's `vm`: the asset scripts, and the game itself for the snapshot. `vm` is not a security boundary, so the verified build runs them in one job and compiles in another. `node tools/jsc/data.js <id>` writes what they produced: `{ "format": 1, "id", "assets", "snapshot" }`, where a value is a whole number, a string, a boolean, null, an array or plain object of those, or a typed array as `{ "$typed": "Uint8Array", "base64": "..." }`. `--data FILE` compiles from it. The file is read as hostile: known types only, depth and size limits, names in the forms jsc gives them, and only the snapshot names this game's compiler would take, which `wantedKeys` in `snapshot.js` finds from the parsed program without running it. `tools/data-check.js` proves the C from data is the C from running the game, refuses fourteen kinds of bad data, and compiles both games with `vm` switched off.

## How JavaScript becomes C

- **One instance.** Module consts and `create`'s locals become file-scope statics, `create`'s body becomes `init()` (rerun at every launch), and module code runs once in `jsc_module_init()`. A function nested in another is lifted beside it, and the locals it captures become statics named `<owner>__<name>`.
- **Types.** Every binding, struct field, parameter and return gets one type, found by a fixpoint over the whole program. A value seen as two types stops the compile and names both. Numbers and booleans are `int32_t`. Object literals become structs, one per shape, and any object with `w, h, ax, ay, data` is the one sprite struct, laid out like `con_sprite_t`. Typed arrays keep their element type. A plain array of numbers is an `int32_t` array. An array that grows by `push` becomes a C array of fixed capacity plus a `_len`.
- **Numbers.** A product is computed in `int64_t`, which holds it exactly. The result is narrowed where JavaScript would truncate: at `| & ^ << >> >>>`, typed-array stores and int32 storage. A store JavaScript would have kept as a double goes through `JSC_N(v, line)`, and a build with `-DJSC_CHECK` stops at that `game.js` line if the value does not fit. Shifts mask their count with 31, and generated code builds with `-fwrapv`.
- **Order.** C leaves argument order open. When two parts of one expression have effects (`rng.range`, `input.take`, a call that writes state), all but the last go into temporaries in the JavaScript's order. Inside a branch of `?:`, `&&` or `||` that is an error, because hoisting would run code JavaScript skips.
- **Strings** are literals, assets, `con.arg`, and `+` chains. A chain becomes one `jsc_fmt` call into a ring of sixteen buffers. That string is good for the statement it is in, so keeping it in a static or a field is refused. `===` on strings is `jsc_streq`, and a string is truthy when non-empty. Every literal is written by `cstr.js`: printable ASCII as itself, and the quote, the backslash, `?` and every other byte as a three-digit octal escape, so no string can end its literal or form a trigraph. Cartridge C builds with `-Werror=trigraphs` on the console and in the replays; `test/strings.js` holds fifteen awkward strings to their bytes through both writers.
- **Set-up runs at compile time.** `snapshot.js` boots the cartridge in node with the real shim and takes the value of every constant that is plain data, is never written afterwards, and does not depend on the console (input, generator, save, dev arguments). Each becomes constant C data. So set-up code may use any JavaScript (helper functions, `concat`, inline functions, `new Array(n).fill(...)`); only per-tick code has to be in the subset.
- **Objects and arrays keep JavaScript's identity.** An array filled with existing objects holds references; one filled with new objects owns them, and a local that pushed a new object follows it into the array. A new object a function returns comes from a ring of instances for that `return` (`objectRing`), so results kept in fields stay distinct. Typed arrays and arrays made inside a function have one buffer per place in the code. A string kept in a static or a field is copied into its own buffer, as a JavaScript string is a value.
- **Constants fold.** Asset numbers, module consts and arithmetic on them become literals, so in Scarf Trick's C `C.GOLD` is `37`, `RING - 1` is `1023` and `A.pal.length` is `104`.
- **Dropped:** `api.setStatus`, `snd.tick` (the shell ticks the sound), `gfx.present`, `manual()`, `pure`, and the hooks `key`, `__bot`, `setMuted`, `gesture`, `destroy`.

## The subset

Accepted: `const`/`let`, `if`, `for`, `while`, `do`, `break`, `continue`, `return`, the integer operators, `?:`, `&&`, `||`, `!`, named function declarations (nested ones too), object literals as structs, arrays (constant, or growable by `push` at module or create level), typed arrays with `.set`, `.subarray` (as `.set`'s source), `.fill` and `.length`, strings as above, `null`, `undefined` (as 0 or NULL), `throw new Error(...)` (as `jsc_abort`), the `typeof X !== "undefined"` guards around a cartridge, and every call in `api.js`.

Refused, each with the line and what to write instead: `/`, float literals, function expressions and arrows, `switch`, `try`, `for..in`/`of`, labels, template strings, destructuring, `this`, `new` for anything but a named typed array, `Math`, `Date` and anything else outside the console API. `test/run.js` holds the list.

It compiles Scarf Trick, the cartridge in this tree, and the fixture in `test/`. Not yet in the subset: `switch`; `forEach`, `some` and `filter` with an inline function; dictionaries keyed by strings; arrays that `splice`; records of several shapes in one array.

## Adding a console call

Add it to `api.js`: argument kinds, the C it becomes, whether it has an effect (`pure`), and which arguments are screen coordinates. If the C console has no such function, write it in `firmware/console/console.c` as a translation of the shim's, then check it with `node tools/golden/shim-check.js` and `npm run host-check`.
