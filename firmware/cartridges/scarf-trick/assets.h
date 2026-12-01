/* GENERATED FILE. DO NOT EDIT. Written by tools/jsc from games/scarf-trick/assets.js. */
#ifndef ST_ASSETS_H
#define ST_ASSETS_H
#include <stdint.h>
#include "console.h"

struct st_spr {
    int16_t w;
    int16_t h;
    int16_t ax;
    int16_t ay;
    const uint8_t *data;
    int32_t data_len;
};
struct st_C {
    int32_t INK;
    int32_t FLOOR;
    int32_t FLOOR2;
    int32_t CURTAIN;
    int32_t FOLD;
    int32_t GOLD;
    int32_t GOLD2;
    int32_t WHITE;
    int32_t GREY;
    int32_t PINK;
    int32_t BLACK;
    int32_t BAND;
    int32_t DIM;
    int32_t SILK;
    int32_t SHINE;
    int32_t SHADE;
};
struct st_root {
    struct st_C C;
    const uint8_t *pal;
    int32_t pal_len;
    struct st_spr rabbit;
    struct st_spr star;
    struct st_spr hat;
    const struct st_spr *silks;
    int32_t silks_len;
};
struct st_K_MANUAL_t {
    const char * const *items;
    int32_t items_len;
};
struct st_K_BEGIN_t {
    const int32_t * const *items;
    int32_t items_len;
};
struct st_K_TADA_t {
    const int32_t * const *items;
    int32_t items_len;
};
struct st_K_OOPS_t {
    const int32_t * const *items;
    int32_t items_len;
};
extern const struct st_root SCARF_TRICK_ASSETS;
extern const struct st_K_MANUAL_t st_K_MANUAL;
extern const struct st_K_BEGIN_t st_K_BEGIN;
extern const struct st_K_TADA_t st_K_TADA;
extern const struct st_K_OOPS_t st_K_OOPS;

#endif
