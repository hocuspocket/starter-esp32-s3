/* The runtime of C written by tools/jsc, the cartridge compiler: JavaScript's
   integer rules, strings built for a moment, the save blob as the shim hands it
   over. Hand written, pure C99; jsc_rt.c is its other half.

   Numbers. A cartridge's JavaScript computes in doubles and truncates to int32
   at a bit operator (ToInt32). The compiler carries a product in int64, which
   holds it exactly, and narrows where JavaScript would:
     JSC_I32(v)     ToInt32: wraps, as `v | 0` does
     JSC_N(v, line) a value stored in an int32 that JavaScript kept as a double;
                    with JSC_CHECK defined it stops at the cartridge's line when
                    the value does not fit, where the device and the emulator
                    would otherwise part quietly
   Shifts mask their count with 31 and shift as unsigned where C would not
   define a negative shift. Generated code is built with -fwrapv. */
#ifndef HOCUS_JSC_RT_H
#define HOCUS_JSC_RT_H
#include <stdint.h>
#include <stddef.h>
#include <string.h>
#include "console.h"

#define JSC_I32(v) ((int32_t)(uint32_t)(int64_t)(v))
#define JSC_SHL(a, n) ((int32_t)((uint32_t)(a) << ((n) & 31)))
#define JSC_SHR(a, n) ((int32_t)(a) >> ((n) & 31))
#define JSC_USHR(a, n) ((int64_t)((uint32_t)(a) >> ((n) & 31)))

#ifdef JSC_CHECK
void jsc_overflow(int64_t v, int line);
static inline int32_t JSC_N(int64_t v, int line) { if (v != (int32_t)v) jsc_overflow(v, line); return (int32_t)v; }
void jsc_full(const char *what, int line);
#define JSC_PUSH_CHECK(n, cap, what, line) ((n) >= (cap) ? jsc_full(what, line) : (void)0)
#else
#define JSC_N(v, line) ((int32_t)(v))
#define JSC_PUSH_CHECK(n, cap, what, line) ((void)0)
#endif

/* a push onto an array whose room jsc had to guess: checked in every build */
void jsc_full_guard(const char *what, int line);
#define JSC_PUSH_GUARD(n, cap, what, line) ((n) >= (cap) ? jsc_full_guard(what, line) : (void)0)

static inline int32_t jsc_sign(int32_t v) { return v > 0 ? 1 : (v < 0 ? -1 : 0); }

/* strings: a truthy string is a non-empty one; con_arg's NULL is null */
static inline int jsc_truthy_s(const char *s) { return s != NULL && s[0] != 0; }
static inline int jsc_streq(const char *a, const char *b)
{
    if (a == NULL || b == NULL) return a == b;
    return strcmp(a, b) == 0;
}
static inline const char *jsc_or_s(const char *a, const char *b) { return jsc_truthy_s(a) ? a : b; }
static inline int32_t jsc_strlen(const char *s) { return s ? (int32_t)strlen(s) : 0; }
static inline int32_t jsc_char_code(const char *s, int32_t i) { return (s && i >= 0 && i < (int32_t)strlen(s)) ? (uint8_t)s[i] : 0; }
/* A string kept in a static or a struct field: its own copy, since a JavaScript
   string is a value. 62 characters and the end, more than a line of the screen
   holds; null is kept apart from "" as JavaScript keeps it. */
typedef struct { char s[63]; char null; } jsc_str_t;
static inline jsc_str_t jsc_str(const char *v)
{
    jsc_str_t r;
    if (!v) { r.s[0] = 0; r.null = 1; return r; }
    size_t n = strlen(v);
    if (n > sizeof r.s - 1) n = sizeof r.s - 1;
    memcpy(r.s, v, n);
    r.s[n] = 0;
    r.null = 0;
    return r;
}
static inline const char *jsc_sval(const jsc_str_t *v) { return v->null ? NULL : v->s; }

/* a string as a number: Number(s) truncated (jsc_num), and parseInt(s, 10); NaN is 0 */
int64_t jsc_num(const char *s);
int64_t jsc_parse_int(const char *s);
/* A string built by concatenation or a string method, in one of a ring of
   buffers (in big memory): good until 64 more have been built, which covers a
   loop that builds a number's text a character at a time. A cartridge that
   keeps one in a static or a field does not compile. */
const char *jsc_fmt(const char *fmt, ...);
const char *jsc_char_at(const char *s, int32_t i);
const char *jsc_slice(const char *s, int32_t a, int32_t b);
const char *jsc_substring(const char *s, int32_t a, int32_t b);
const char *jsc_upper(const char *s);
const char *jsc_lower(const char *s);
int32_t jsc_str_index(const char *s, const char *needle);

/* the save blob: read hands back a copy, write copies it in and commits, as the shim does */
uint8_t *jsc_save_read(con_t *c);
void jsc_save_write(con_t *c, const uint8_t *bytes);

/* snd.seq on rows known only at run time: [dt, ch, freq, len, vol, env] each */
void jsc_seq(const int32_t *const *rows, int32_t n);

/* typed arrays that outgrow internal RAM, and ones sized at run time */
void *jsc_alloc_zero(size_t bytes);
void jsc_abort(const char *msg);

#endif
