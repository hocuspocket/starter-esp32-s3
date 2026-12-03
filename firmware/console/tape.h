/* Development serial replay. Built out completely when HOCUS_TAPE is off. */
#ifndef HOCUS_TAPE_H
#define HOCUS_TAPE_H
#ifdef ESP_PLATFORM
#include "sdkconfig.h"
#endif
#if CONFIG_HOCUS_TAPE
#include "cart.h"
typedef void (*tape_emit_fn)(const char *line);
typedef void (*tape_shot_fn)(void);
void tape_init(con_t *c, const cart_t *const *slots, int count,
               tape_emit_fn emit, tape_shot_fn shot);
/* Feed serial bytes on the console task only. Returns 1 after a command. */
int tape_byte(char ch);
int tape_active(void);
#endif
#endif
