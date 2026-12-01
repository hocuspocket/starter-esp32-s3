/* Host build of the console: runs the test cartridge for a number of ticks,
   writes the last frame as a PPM, prints a hash of the framebuffer and times
   the draw. The same console.c and testcart.c go onto the device, so a
   frame that is wrong here is wrong there too, and can be fixed without a
   board on the desk.

     make && ./console-host [ticks] [outdir]     writes menu.ppm and frame.ppm
*/
#define _POSIX_C_SOURCE 200112L   /* 200112L, not 199309L: macOS hides snprintf below it */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include "console.h"
#include "cart.h"
#include "shell.h"
#include "testcart.h"

static uint8_t FB[CON_PIXELS];

void *con_alloc_big(size_t bytes)
{
    /* Not zeroed, as PSRAM is not: a cartridge that reads a surface byte it
       never wrote sees 0xA5 here and noise on the device, and the golden
       catches it. */
    void *p = malloc(bytes);
    if (!p) { fprintf(stderr, "host: out of memory for %zu bytes\n", bytes); exit(2); }
    memset(p, 0xA5, bytes);
    return p;
}

static uint32_t fnv1a(const uint8_t *p, size_t n)
{
    uint32_t h = 0x811C9DC5u;
    for (size_t i = 0; i < n; i++) { h ^= p[i]; h *= 0x01000193u; }
    return h;
}

static void write_ppm(const char *path, const con_t *c)
{
    FILE *f = fopen(path, "wb");
    if (!f) { perror(path); exit(2); }
    fprintf(f, "P6\n%d %d\n255\n", CON_W, CON_H);
    for (int i = 0; i < CON_PIXELS; i++) {
        uint16_t v = c->pal[c->fb[i]];
        uint8_t rgb[3] = { (uint8_t)((v >> 8) & 0xF8), (uint8_t)((v >> 3) & 0xFC), (uint8_t)((v << 3) & 0xF8) };
        fwrite(rgb, 1, 3, f);
    }
    fclose(f);
}

static void load_save(const char *id, uint8_t *blob) { (void)id; memset(blob, 0, 256); }

/* The scripted session: the boot screen runs 120 ticks, the menu is
   photographed at tick 140, Start launches slot 01 at tick 150, the fade
   takes 18 ticks, then the cartridge is driven: RIGHT held from its tick 30
   to 90 and A pressed at 40, the way the earlier harness did. */
int main(int argc, char **argv)
{
    int ticks = argc > 1 ? atoi(argv[1]) : 300;
    const char *dir = argc > 2 ? argv[2] : ".";
    char menu_path[512], frame_path[512];
    snprintf(menu_path, sizeof menu_path, "%s/menu.ppm", dir);
    snprintf(frame_path, sizeof frame_path, "%s/frame.ppm", dir);
    static const cart_t *const SLOTS[] = { &TESTCART };
    con_t con;
    con_init(&con, FB);
    shell_init(&con, SLOTS, 1, load_save);
    shell_stats_t st = { 60, 60, 0, 0, 0, 0, 15 };
    shell_set_stats(&st);
    uint32_t menu_hash = 0;
    int cart_t0 = -1;
    for (int t = 0; t < ticks; t++) {
        uint16_t held = 0;
        if (t == 150 || t == 151) held |= BTN_BIT(BTN_START);
        if (cart_t0 < 0 && shell_running()) cart_t0 = t;
        if (cart_t0 >= 0) {
            int ct = t - cart_t0;
            if (ct >= 30 && ct < 90) held |= BTN_BIT(BTN_RIGHT);
            if (ct == 40 || ct == 41) held |= BTN_BIT(BTN_A);
        }
        con_input_sample(&con, held);
        shell_update(&con);
        if (t == 140) {
            shell_draw(&con);
            menu_hash = fnv1a(FB, CON_PIXELS);
            write_ppm(menu_path, &con);
        }
    }
    shell_draw(&con);
    printf("host: %d ticks, menu hash %08x, frame hash %08x, rng %08x, cartridge started at tick %d, mode %d\n",
           ticks, menu_hash, fnv1a(FB, CON_PIXELS), con.rng, cart_t0, shell_mode());

    struct timespec a, b;
    clock_gettime(CLOCK_MONOTONIC, &a);
    for (int i = 0; i < 1000; i++) shell_draw(&con);
    clock_gettime(CLOCK_MONOTONIC, &b);
    double us = ((b.tv_sec - a.tv_sec) * 1e9 + (b.tv_nsec - a.tv_nsec)) / 1000.0 / 1000.0;
    printf("host: draw %.1f us per frame over 1000 frames\n", us);
    write_ppm(frame_path, &con);
    printf("host: wrote %s and %s\n", menu_path, frame_path);
    return 0;
}
