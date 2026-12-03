/* Serial bytes from stdin take exactly the board's tape path. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "tape.h"
#include "cart_list.h"

static con_t con;
static uint8_t fb[CON_PIXELS];
static const cart_t *const slots[] = { HOCUS_CART_LIST };
void *con_alloc_big(size_t n)
{
    void *p = malloc(n);
    if (!p) exit(2);
    memset(p, 0xa5, n);
    return p;
}
static void reply(const char *s) { puts(s); fflush(stdout); }
static void picture(void)
{
    static const char b64[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    printf("SHOT BEGIN %d %d\nP ", CON_W, CON_H);
    for (int i = 0; i < 256; i++) printf("%04x", con.pal[i]);
    putchar('\n');
    for (int i = 0; i < CON_PIXELS; i += 3) {
        unsigned v = ((unsigned)fb[i] << 16) | ((unsigned)fb[i + 1] << 8) | fb[i + 2];
        putchar(b64[v >> 18]); putchar(b64[(v >> 12) & 63]);
        putchar(b64[(v >> 6) & 63]); putchar(b64[v & 63]);
        if (i % 60 == 57) putchar('\n');
    }
    puts("SHOT END");
}
int main(void)
{
    con_init(&con, fb);
    tape_init(&con, slots, sizeof slots / sizeof slots[0], reply, picture);
    int ch;
    while ((ch = getchar()) != EOF) tape_byte((char)ch);
    return 0;
}
