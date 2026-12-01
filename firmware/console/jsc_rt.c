/* The runtime of C written by tools/jsc. See jsc_rt.h. */
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include "jsc_rt.h"
#include "snd.h"

#define JSC_RING 64
#define JSC_STR 128

static char *jsc_slot(void)
{
    static char *ring;
    static int next;
    if (!ring) ring = (char *)jsc_alloc_zero(JSC_RING * JSC_STR);
    char *out = ring + next * JSC_STR;
    next = (next + 1) % JSC_RING;
    return out;
}

const char *jsc_fmt(const char *fmt, ...)
{
    char *out = jsc_slot();
    va_list ap;
    va_start(ap, fmt);
    vsnprintf(out, JSC_STR, fmt, ap);
    va_end(ap);
    return out;
}

/* JavaScript's index rules: negative from the end for slice, clamped for both */
static int32_t clampi(int32_t v, int32_t n) { return v < 0 ? 0 : (v > n ? n : v); }
static const char *span(const char *s, int32_t a, int32_t b)
{
    char *out = jsc_slot();
    int32_t n = b - a;
    if (n < 0) n = 0;
    if (n > JSC_STR - 1) n = JSC_STR - 1;
    memcpy(out, s + a, (size_t)n);
    out[n] = 0;
    return out;
}
const char *jsc_char_at(const char *s, int32_t i)
{
    int32_t n = jsc_strlen(s);
    if (!s || i < 0 || i >= n) return "";
    return span(s, i, i + 1);
}
const char *jsc_slice(const char *s, int32_t a, int32_t b)
{
    int32_t n = jsc_strlen(s);
    if (!s) return "";
    if (a < 0) a += n;
    if (b < 0) b += n;
    a = clampi(a, n); b = clampi(b, n);
    return span(s, a, b);
}
const char *jsc_substring(const char *s, int32_t a, int32_t b)
{
    int32_t n = jsc_strlen(s);
    if (!s) return "";
    a = clampi(a, n); b = clampi(b, n);
    if (a > b) { int32_t t = a; a = b; b = t; }
    return span(s, a, b);
}
const char *jsc_upper(const char *s)
{
    char *out = jsc_slot();
    int32_t i = 0;
    for (; s && s[i] && i < JSC_STR - 1; i++) out[i] = (s[i] >= 'a' && s[i] <= 'z') ? (char)(s[i] - 32) : s[i];
    out[i] = 0;
    return out;
}
const char *jsc_lower(const char *s)
{
    char *out = jsc_slot();
    int32_t i = 0;
    for (; s && s[i] && i < JSC_STR - 1; i++) out[i] = (s[i] >= 'A' && s[i] <= 'Z') ? (char)(s[i] + 32) : s[i];
    out[i] = 0;
    return out;
}
int32_t jsc_str_index(const char *s, const char *needle)
{
    if (!s || !needle) return -1;
    const char *p = strstr(s, needle);
    return p ? (int32_t)(p - s) : -1;
}

static int jsc_space(int c) { return c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\f' || c == '\v'; }
int64_t jsc_num(const char *s)
{
    if (!s) return 0;
    while (jsc_space((unsigned char)*s)) s++;
    if (!*s) return 0;
    char *end;
    double v = strtod(s, &end);
    while (jsc_space((unsigned char)*end)) end++;
    if (*end || v != v || v > 9e18 || v < -9e18) return 0;
    return (int64_t)v;
}
int64_t jsc_parse_int(const char *s)
{
    if (!s) return 0;
    while (jsc_space((unsigned char)*s)) s++;
    int neg = 0;
    if (*s == '-' || *s == '+') { neg = *s == '-'; s++; }
    int64_t v = 0;
    int any = 0;
    while (*s >= '0' && *s <= '9' && v < 900000000000000000LL) { v = v * 10 + (*s - '0'); s++; any = 1; }
    if (!any) return 0;
    return neg ? -v : v;
}

static uint8_t SAVE_OUT[256];
uint8_t *jsc_save_read(con_t *c)
{
    memcpy(SAVE_OUT, c->save, sizeof SAVE_OUT);
    return SAVE_OUT;
}
void jsc_save_write(con_t *c, const uint8_t *bytes)
{
    if (!bytes) return;
    if (bytes != c->save) memcpy(c->save, bytes, sizeof c->save);
    con_save_commit(c);
}

void jsc_seq(const int32_t *const *rows, int32_t n)
{
    snd_row_t r[SND_SCHED_MAX];
    if (n > SND_SCHED_MAX) n = SND_SCHED_MAX;
    for (int32_t i = 0; i < n; i++) {
        const int32_t *x = rows[i];
        r[i].dt = (int16_t)x[0]; r[i].ch = (int16_t)x[1]; r[i].freq = (int16_t)x[2];
        r[i].len = (int16_t)x[3]; r[i].vol = (int16_t)x[4]; r[i].env = (int16_t)x[5];
    }
    snd_seq(r, n);
}

void *jsc_alloc_zero(size_t bytes)
{
    void *p = con_alloc_big(bytes ? bytes : 1);
    memset(p, 0, bytes);
    return p;
}

void jsc_abort(const char *msg)
{
    fprintf(stderr, "cartridge stopped: %s\n", msg);
    abort();
}

void jsc_full_guard(const char *what, int line)
{
    fprintf(stderr, "cartridge stopped: game.js line %d pushes past the room of %s\n", line, what);
    abort();
}

#ifdef JSC_CHECK
void jsc_overflow(int64_t v, int line)
{
    fprintf(stderr, "jsc check: game.js line %d stores %lld, which JavaScript keeps as a double and int32 cannot hold\n", line, (long long)v);
    abort();
}
void jsc_full(const char *what, int line)
{
    fprintf(stderr, "jsc check: game.js line %d pushes past the capacity of %s\n", line, what);
    abort();
}
#endif
