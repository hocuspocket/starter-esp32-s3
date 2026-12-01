#include <string.h>
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "driver/spi_master.h"
#include "esp_lcd_panel_io.h"
#include "esp_lcd_panel_vendor.h"
#include "esp_lcd_panel_ops.h"
#include "esp_lcd_panel_st7789.h"
#include "driver/gpio.h"
#include "esp_heap_caps.h"
#include "esp_timer.h"
#include "esp_log.h"
#include "esp_check.h"
#include "console.h"
#include "pins.h"
#include "hal_video.h"
#if HOCUS_LCD_ILI9341
#include "esp_lcd_ili9341.h"
#endif

static const char *TAG = "video";

#define LCD_HOST     SPI2_HOST
#define STRIP_ROWS   16                       /* 240 / 16 = 15 strips a frame */
#define STRIPS       (CON_H / STRIP_ROWS)
#define STRIP_BYTES  (CON_W * STRIP_ROWS * 2)

static esp_lcd_panel_handle_t panel;
static uint16_t *strip[2];                    /* DMA capable, internal RAM */
static SemaphoreHandle_t free_strips;         /* one count per buffer not on the wire */
static uint16_t pal_be[256];                  /* the palette byte swapped for the panel */
static uint64_t strip_sum[STRIPS];            /* a checksum of each strip as last pushed, so unchanged strips are skipped */
static int have_sums;
static uint32_t seq;                          /* every strip ever queued; the buffer is seq & 1 */
static uint32_t last_us, last_strips;
static int lit;                               /* the backlight, once the first frame is on the glass */
/* The overlay: an RGB565 picture drawn over the frame after the palette, so
   its colours are its own whatever the cartridge's palette holds, and with
   blank set, over black in place of the frame. ov_stamp changes with every
   change of it; a strip is pushed when the stamp it was last pushed under
   differs from the one it is under now. */
static const uint16_t *ov_px;
static int ov_x, ov_y, ov_w, ov_h, ov_blank;
static uint32_t ov_stamp, strip_stamp[STRIPS];

static bool IRAM_ATTR on_trans_done(esp_lcd_panel_io_handle_t io, esp_lcd_panel_io_event_data_t *ev, void *ctx)
{
    BaseType_t woken = pdFALSE;
    xSemaphoreGiveFromISR(free_strips, &woken);
    return woken == pdTRUE;
}

#if PIN_LCD_MISO >= 0
/* The panel read back at a clock it can answer at, through a device of its
   own that is gone again before esp_lcd takes the bus. Over SPI an ILI9341
   only gives up a register's first byte unless it is first told which byte
   is wanted (command D9, 0x10 plus the index), so ID4 is read a byte at a
   time: 00 93 41 from a real one. The power mode byte needs no such help
   and shows that anything at all is listening. */
static void lcd_cmd(spi_device_handle_t h, uint8_t cmd, const uint8_t *param, int read, uint8_t *out)
{
    spi_transaction_t tc = { .length = 8, .tx_buffer = &cmd, .flags = SPI_TRANS_CS_KEEP_ACTIVE };
    spi_transaction_t td = { .length = 8, .flags = SPI_TRANS_USE_RXDATA | SPI_TRANS_USE_TXDATA };
    if (param) td.tx_data[0] = *param;
    if (read) td.rxlength = 8;
    spi_device_acquire_bus(h, portMAX_DELAY);
    gpio_set_level(PIN_LCD_DC, 0);
    if (!param && !read) tc.flags = 0;
    spi_device_polling_transmit(h, &tc);
    if (param || read) {
        gpio_set_level(PIN_LCD_DC, 1);
        spi_device_polling_transmit(h, &td);
        if (out) *out = td.rx_data[0];
    }
    spi_device_release_bus(h);
}

static void lcd_probe(void)
{
    spi_device_interface_config_t dev = {
        .clock_speed_hz = 4 * 1000 * 1000, .mode = 0, .spics_io_num = PIN_LCD_CS, .queue_size = 1,
    };
    spi_device_handle_t h = NULL;
    if (spi_bus_add_device(LCD_HOST, &dev, &h) != ESP_OK) return;
    gpio_set_direction(PIN_LCD_DC, GPIO_MODE_OUTPUT);
    uint8_t id[3] = {0}, pwr = 0, madctl = 0, colmod = 0;
    for (int i = 0; i < 3; i++) {
        uint8_t idx = (uint8_t)(0x10 + i + 1);
        lcd_cmd(h, 0xD9, &idx, 0, NULL);
        lcd_cmd(h, 0xD3, NULL, 1, &id[i]);
    }
    lcd_cmd(h, 0x0A, NULL, 1, &pwr);
    lcd_cmd(h, 0x0B, NULL, 1, &madctl);
    lcd_cmd(h, 0x0C, NULL, 1, &colmod);
    spi_bus_remove_device(h);
    const char *verdict = (id[1] == 0x93 && id[2] == 0x41) ? "an ILI9341 answered"
        : ((pwr == 0 || pwr == 0xFF) && id[1] == id[2]) ? "NOTHING ANSWERED, check the panel" : "a panel answered, not with an ILI9341's ID";
    ESP_LOGI(TAG, "panel read back: ID4 %02x %02x %02x, power mode %02x, MADCTL %02x, pixel format %02x: %s",
             id[0], id[1], id[2], pwr, madctl, colmod, verdict);
}

/* Is the panel's memory written correctly at this clock? Four rows of
   noise go in at the clock under test and come back at 4 MHz, where reads
   are safe. The panel returns 18 bits a pixel whatever went in, so each
   colour is compared in the bits that were written. Returns the number of
   pixels that came back wrong, or -1 if the test could not run. */
#define LINK_PX (240 * 4)
static void lcd_window(spi_device_handle_t h)
{
    static const uint8_t col[4] = { 0, 0, 0, 239 }, row[4] = { 0, 0, 0, 3 };
    uint8_t fmt = 0x55, mad = 0x08;
    spi_transaction_t t = { .length = 32, .flags = SPI_TRANS_USE_TXDATA };
    lcd_cmd(h, 0x3A, &fmt, 0, NULL);
    lcd_cmd(h, 0x36, &mad, 0, NULL);
    for (int k = 0; k < 2; k++) {
        uint8_t cmd = k ? 0x2B : 0x2A;
        spi_transaction_t tc = { .length = 8, .tx_buffer = &cmd, .flags = SPI_TRANS_CS_KEEP_ACTIVE };
        memcpy(t.tx_data, k ? row : col, 4);
        spi_device_acquire_bus(h, portMAX_DELAY);
        gpio_set_level(PIN_LCD_DC, 0);
        spi_device_polling_transmit(h, &tc);
        gpio_set_level(PIN_LCD_DC, 1);
        spi_device_polling_transmit(h, &t);
        spi_device_release_bus(h);
    }
}

static int lcd_link_errors(int hz)
{
    spi_device_interface_config_t slow_cfg = {
        .clock_speed_hz = 4 * 1000 * 1000, .mode = 0, .spics_io_num = PIN_LCD_CS, .queue_size = 1,
    };
    /* The device under test is set up as esp_lcd sets its own up: half
       duplex, and chip select taken low cs_lead bit times before the clock. */
    spi_device_interface_config_t fast_cfg = slow_cfg;
    fast_cfg.clock_speed_hz = hz;
    fast_cfg.flags = SPI_DEVICE_HALFDUPLEX;
    uint8_t *tx = heap_caps_malloc(LINK_PX * 2, MALLOC_CAP_DMA), *rx = heap_caps_malloc(LINK_PX * 3 + 4, MALLOC_CAP_DMA);
    spi_device_handle_t h = NULL;
    int bad = -1;
    if (!tx || !rx) goto out;
    uint32_t x = 0x2545F491u ^ (uint32_t)hz;
    for (int i = 0; i < LINK_PX * 2; i++) { x ^= x << 13; x ^= x >> 17; x ^= x << 5; tx[i] = (uint8_t)(x >> 11); }

    if (spi_bus_add_device(LCD_HOST, &slow_cfg, &h) != ESP_OK) goto out;
    lcd_window(h);
    spi_bus_remove_device(h);

    if (spi_bus_add_device(LCD_HOST, &fast_cfg, &h) != ESP_OK) goto out;
    {
        uint8_t cmd = 0x2C;
        spi_transaction_t tc = { .length = 8, .tx_buffer = &cmd, .flags = SPI_TRANS_CS_KEEP_ACTIVE };
        spi_transaction_t td = { .length = LINK_PX * 2 * 8, .tx_buffer = tx };
        spi_device_acquire_bus(h, portMAX_DELAY);
        gpio_set_level(PIN_LCD_DC, 0);
        spi_device_polling_transmit(h, &tc);
        gpio_set_level(PIN_LCD_DC, 1);
        spi_device_polling_transmit(h, &td);
        spi_device_release_bus(h);
    }
    spi_bus_remove_device(h);

    if (spi_bus_add_device(LCD_HOST, &slow_cfg, &h) != ESP_OK) goto out;
    lcd_window(h);
    {
        uint8_t cmd = 0x2E;
        spi_transaction_t tc = { .length = 8, .tx_buffer = &cmd, .flags = SPI_TRANS_CS_KEEP_ACTIVE };
        spi_transaction_t td = { .length = (LINK_PX * 3 + 1) * 8, .rxlength = (LINK_PX * 3 + 1) * 8, .rx_buffer = rx };
        spi_device_acquire_bus(h, portMAX_DELAY);
        gpio_set_level(PIN_LCD_DC, 0);
        spi_device_polling_transmit(h, &tc);
        gpio_set_level(PIN_LCD_DC, 1);
        spi_device_polling_transmit(h, &td);
        spi_device_release_bus(h);
    }
    spi_bus_remove_device(h);

    bad = 0;
    for (int i = 0; i < LINK_PX; i++) {
        uint16_t v = (uint16_t)((tx[2 * i] << 8) | tx[2 * i + 1]);
        const uint8_t *p = rx + 1 + 3 * i;          /* one dummy byte comes first */
        if ((p[0] >> 3) != (v >> 11) || (p[1] >> 2) != ((v >> 5) & 63) || (p[2] >> 3) != (v & 31)) bad++;
    }
out:
    free(tx);
    free(rx);
    return bad;
}

/* The clock to run the panel at: the fast one if the board names one and
   the panel proves it, the safe one otherwise. One clean round proves
   nothing: on the ES3N28P about half the writes at 80 MHz land and half
   come back with nearly every pixel wrong, whatever the SPI mode or the
   chip select's lead, so a single round passes every other boot. The fast
   clock has to pass every one of LINK_ROUNDS. The safe clock is tested the
   same way first; if that fails the test is what is wrong (a panel that
   reads back differently), and the safe clock stands. */
#define LINK_ROUNDS 16
static int lcd_pick_clock(void)
{
#ifdef HOCUS_LCD_HZ_FAST
    int safe = lcd_link_errors(HOCUS_LCD_HZ), clean = 0;
    for (int i = 0; safe == 0 && i < LINK_ROUNDS; i++) {
        if (lcd_link_errors(HOCUS_LCD_HZ_FAST) != 0) break;
        clean++;
    }
    ESP_LOGI(TAG, "link test: %d of %d pixels wrong at %d MHz; at %d MHz %d of %d rounds clean, so %d MHz",
             safe, LINK_PX, HOCUS_LCD_HZ / 1000000, HOCUS_LCD_HZ_FAST / 1000000, clean, LINK_ROUNDS,
             (clean == LINK_ROUNDS ? HOCUS_LCD_HZ_FAST : HOCUS_LCD_HZ) / 1000000);
    if (clean == LINK_ROUNDS) return HOCUS_LCD_HZ_FAST;
#endif
    return HOCUS_LCD_HZ;
}
#endif

void hal_video_init(void)
{
    spi_bus_config_t bus = {
        .sclk_io_num = PIN_LCD_SCL,
        .mosi_io_num = PIN_LCD_SDA,
        .miso_io_num = PIN_LCD_MISO,
        .quadwp_io_num = -1,
        .quadhd_io_num = -1,
        .max_transfer_sz = STRIP_BYTES,
    };
    ESP_ERROR_CHECK(spi_bus_initialize(LCD_HOST, &bus, SPI_DMA_CH_AUTO));
    int hz = HOCUS_LCD_HZ;
#if PIN_LCD_MISO >= 0
    lcd_probe();
    hz = lcd_pick_clock();
#endif

    free_strips = xSemaphoreCreateCounting(2, 2);
    for (int i = 0; i < 2; i++) {
        strip[i] = heap_caps_malloc(STRIP_BYTES, MALLOC_CAP_DMA | MALLOC_CAP_INTERNAL);
        if (!strip[i]) { ESP_LOGE(TAG, "no DMA memory for strip %d", i); abort(); }
    }

    esp_lcd_panel_io_handle_t io = NULL;
    esp_lcd_panel_io_spi_config_t io_cfg = {
        .dc_gpio_num = PIN_LCD_DC,
        .cs_gpio_num = PIN_LCD_CS,
        .pclk_hz = hz,
        .lcd_cmd_bits = 8,
        .lcd_param_bits = 8,
        .spi_mode = 0,
        .trans_queue_depth = 4,
        .on_color_trans_done = on_trans_done,
        .user_ctx = NULL,
    };
    ESP_ERROR_CHECK(esp_lcd_new_panel_io_spi(LCD_HOST, &io_cfg, &io));

    esp_lcd_panel_dev_config_t panel_cfg = {
        .reset_gpio_num = PIN_LCD_RST,
        .rgb_ele_order = HOCUS_LCD_BGR ? LCD_RGB_ELEMENT_ORDER_BGR : LCD_RGB_ELEMENT_ORDER_RGB,
        .bits_per_pixel = 16,
    };
#if HOCUS_LCD_ILI9341
    ESP_ERROR_CHECK(esp_lcd_new_panel_ili9341(io, &panel_cfg, &panel));
#else
    ESP_ERROR_CHECK(esp_lcd_new_panel_st7789(io, &panel_cfg, &panel));
#endif
    ESP_ERROR_CHECK(esp_lcd_panel_reset(panel));
    ESP_ERROR_CHECK(esp_lcd_panel_init(panel));
    ESP_ERROR_CHECK(esp_lcd_panel_swap_xy(panel, HOCUS_LCD_SWAP_XY));
    /* menuconfig's HOCUS_LCD_ROTATE_180 flips both mirrors: half a turn. */
#if CONFIG_HOCUS_LCD_ROTATE_180
    ESP_ERROR_CHECK(esp_lcd_panel_mirror(panel, !HOCUS_LCD_MIRROR_X, !HOCUS_LCD_MIRROR_Y));
#else
    ESP_ERROR_CHECK(esp_lcd_panel_mirror(panel, HOCUS_LCD_MIRROR_X, HOCUS_LCD_MIRROR_Y));
#endif
    ESP_ERROR_CHECK(esp_lcd_panel_invert_color(panel, HOCUS_LCD_INVERT));
    ESP_ERROR_CHECK(esp_lcd_panel_disp_on_off(panel, true));
    if (PIN_LCD_BL >= 0) {
        /* The panel's memory is noise until the first frame lands; the
           light comes on with it, in hal_video_present. */
        gpio_set_direction(PIN_LCD_BL, GPIO_MODE_OUTPUT);
        gpio_set_level(PIN_LCD_BL, 0);
    }
    ESP_LOGI(TAG, "%s on SPI2 at %d MHz: SCL %d SDA %d CS %d DC %d RST %d BL %d, %d strips of %d rows",
             HOCUS_LCD_ILI9341 ? "ILI9341" : "ST7789",
             hz / 1000000, PIN_LCD_SCL, PIN_LCD_SDA, PIN_LCD_CS, PIN_LCD_DC, PIN_LCD_RST, PIN_LCD_BL,
             STRIPS, STRIP_ROWS);
}

void hal_video_sleep(void)
{
    if (!panel) return;
    xSemaphoreTake(free_strips, portMAX_DELAY);
    xSemaphoreTake(free_strips, portMAX_DELAY);
    xSemaphoreGive(free_strips);
    xSemaphoreGive(free_strips);
    if (PIN_LCD_BL >= 0) gpio_set_level(PIN_LCD_BL, 0);
    lit = 0;
    (void)esp_lcd_panel_disp_on_off(panel, false);
    (void)esp_lcd_panel_disp_sleep(panel, true);   /* not every driver has it; the panel is reset at boot anyway */
}

/* Two independent 32-bit sums over a strip's 1200 words. A strip that
   changed and kept both sums would be left unpushed; that is one chance in
   2^64 a strip, against a second framebuffer's 76.8 KB of RAM and the time
   to compare and copy it sixty times a second. */
static inline uint64_t sum_strip(const uint8_t *p)
{
    const uint32_t *w = (const uint32_t *)(const void *)p;
    uint32_t a = 0x811C9DC5u, b = 0x9E3779B9u;
    for (int i = 0; i < CON_W * STRIP_ROWS / 4; i++) {
        uint32_t v = w[i];
        a = (a ^ v) * 0x01000193u;
        b = (b + v) * 0x85EBCA6Bu;
        b ^= b >> 15;
    }
    return ((uint64_t)a << 32) | b;
}

void hal_video_present(const uint8_t *fb, const uint16_t *pal, int pal_changed)
{
    int64_t t0 = esp_timer_get_time();
    /* The panel takes the high byte of each 565 word first; the S3 stores the
       low byte first, so the palette is swapped once here and the pixel loop
       is a plain lookup. */
    for (int i = 0; i < 256; i++) pal_be[i] = (uint16_t)((pal[i] << 8) | (pal[i] >> 8));
    /* Only strips that differ from the last pushed frame go over the wire.
       A full frame at 40 MHz is 30 ms; a menu with one moving thing is a
       strip or two, well inside a 60 Hz frame. A palette change makes every
       strip different in colour and none in index, so it pushes them all. */
    int pushed = 0;
    for (int s = 0; s < STRIPS; s++) {
        const uint8_t *src = fb + s * STRIP_ROWS * CON_W;
        uint64_t sum = sum_strip(src);
        int y0 = s * STRIP_ROWS;
        uint32_t stamp = (ov_blank || (ov_px && ov_y < y0 + STRIP_ROWS && ov_y + ov_h > y0)) ? ov_stamp : 0;
        if (have_sums && !pal_changed && sum == strip_sum[s] && stamp == strip_stamp[s]) continue;
        strip_sum[s] = sum;
        strip_stamp[s] = stamp;
        /* The buffers alternate in the order strips are queued, across
           presents and not per present: the semaphore only bounds how many
           are in flight, and completions come back in order, so after the
           take the one still on the wire is the other buffer. A per-present
           counter let an odd frame's last strip be overwritten by the next
           frame's first while it was still on the wire. */
        xSemaphoreTake(free_strips, portMAX_DELAY);
        uint16_t *dst = strip[seq++ & 1];
        if (ov_blank) memset(dst, 0, STRIP_BYTES);
        else for (int i = 0; i < CON_W * STRIP_ROWS; i += 4) {
            dst[i] = pal_be[src[i]];
            dst[i + 1] = pal_be[src[i + 1]];
            dst[i + 2] = pal_be[src[i + 2]];
            dst[i + 3] = pal_be[src[i + 3]];
        }
        if (stamp && ov_px) {
            int r0 = ov_y > y0 ? ov_y : y0, r1 = ov_y + ov_h < y0 + STRIP_ROWS ? ov_y + ov_h : y0 + STRIP_ROWS;
            for (int y = r0; y < r1; y++) {
                const uint16_t *o = ov_px + (y - ov_y) * ov_w;
                uint16_t *d = dst + (y - y0) * CON_W + ov_x;
                for (int x = 0; x < ov_w; x++)
                    if (o[x] != HAL_OV_CLEAR) d[x] = (uint16_t)((o[x] << 8) | (o[x] >> 8));
            }
        }
        ESP_ERROR_CHECK(esp_lcd_panel_draw_bitmap(panel, 0, y0, CON_W, y0 + STRIP_ROWS, dst));
        pushed++;
    }
    if (PIN_LCD_BL >= 0 && !lit && pushed) {
        /* Wait for the first frame's last strip to leave before the light. */
        xSemaphoreTake(free_strips, portMAX_DELAY);
        xSemaphoreTake(free_strips, portMAX_DELAY);
        xSemaphoreGive(free_strips);
        xSemaphoreGive(free_strips);
        gpio_set_level(PIN_LCD_BL, 1);
        lit = 1;
    }
    have_sums = 1;
    last_strips = (uint32_t)pushed;
    last_us = (uint32_t)(esp_timer_get_time() - t0);
}

void hal_video_overlay(int x, int y, int w, int h, const uint16_t *px, int blank)
{
    if (x < 0) x = 0;
    if (y < 0) y = 0;
    if (px && (x + w > CON_W || y + h > CON_H)) px = NULL;
    ov_px = px; ov_x = x; ov_y = y; ov_w = w; ov_h = h; ov_blank = blank;
    if (++ov_stamp == 0) ov_stamp = 1;
}

uint32_t hal_video_last_us(void) { return last_us; }
uint32_t hal_video_last_strips(void) { return last_strips; }
int hal_video_strips(void) { return STRIPS; }
