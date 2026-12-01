/* The display: an ST7789 or an ILI9341 over SPI through esp_lcd, by board. Takes the console's
   indexed framebuffer and its RGB565 palette and pushes the frame in strips
   through two DMA buffers, converting the next strip while the last one is
   still on the wire. */
#ifndef HOCUS_HAL_VIDEO_H
#define HOCUS_HAL_VIDEO_H
#include <stdint.h>

void hal_video_init(void);
/* Blocks until the whole frame is queued; the last strip may still be in
   flight when it returns, which is fine because the next call waits for it
   before reusing the buffer. */
void hal_video_present(const uint8_t *fb, const uint16_t *pal, int pal_changed);
/* Microseconds the last present took, convert and queue included, and how
   many of the frame's strips it had to push. */
uint32_t hal_video_last_us(void);
uint32_t hal_video_last_strips(void);
int hal_video_strips(void);
/* Before deep sleep: waits for the strips on the wire, puts the light out
   and the panel to sleep. Called from the loop's task, which owns present. */
void hal_video_sleep(void);
/* A picture over the frame from the next present on: w by h RGB565 pixels
   at x, y, HAL_OV_CLEAR where the frame shows through; with blank the frame
   is black under it. The caller keeps px alive and calls again after
   changing it, and with px NULL and blank 0 to take it away. Called from the
   loop's task. */
#define HAL_OV_CLEAR 0xF81F
void hal_video_overlay(int x, int y, int w, int h, const uint16_t *px, int blank);

#endif
