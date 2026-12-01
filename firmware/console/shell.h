/* The shell: boot screen, the cartridge menu, HOW TO PLAY, launch and home.
   Owns the tick when no cartridge runs and the home chord when one does.
   Pure C like the console; the host runs it too. */
#ifndef HOCUS_SHELL_H
#define HOCUS_SHELL_H
#include "console.h"
#include "cart.h"

#define SHELL_SLOTS 6
#define SHELL_SHOWN 5   /* cards in the menu's row; with more slots it slides */

/* Numbers the running shell measures; the test cartridge prints them. */
typedef struct {
    int fps, tps, push_us, draw_us, free_kb, strips, strips_of;
} shell_stats_t;

/* load_save fills the 256 byte blob for a cartridge id, or zeroes it, before
   the cartridge's init: NVS on the device, nothing on the host. */
typedef void (*shell_load_save_fn)(const char *id, uint8_t *blob256);

void shell_init(con_t *c, const cart_t *const *slots, int n, shell_load_save_fn load_save);
/* Launch a slot on its own after this many idle ticks on the menu, for a
   console with a screen and no buttons yet. 0 turns it off. */
void shell_autostart(int slot, int after_ticks);
void shell_update(con_t *c);
void shell_draw(con_t *c);
const cart_t *shell_running(void);       /* NULL in the menu */
const char *shell_save_id(void);         /* the id whose blob is in c->save, kept after home */
int  shell_mode(void);                   /* SHELL_BOOT, SHELL_MENU, SHELL_MANUAL, SHELL_GAME */
/* Home from outside the ten buttons (Esc on a keyboard): the next tick goes
   to the menu, as the Start and Select chord does. */
void shell_request_home(void);
/* One short line from the firmware, drawn in the menu's corner while it is
   set: the keyboard's state on a console with no buttons. NULL clears it.
   The string must outlive the call. */
void shell_set_note(const char *line);
/* A console that can sleep turns this on: the menu shows SELECT: SLEEP and
   Select there asks for it, which shell_take_sleep reports once. Off, Select
   on the menu does nothing, as before. */
void shell_enable_sleep(int on);
int  shell_take_sleep(void);
void shell_set_stats(const shell_stats_t *st);
const shell_stats_t *shell_stats(void);

enum { SHELL_BOOT, SHELL_MENU, SHELL_MANUAL, SHELL_GAME };

#endif
