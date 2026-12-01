/* Every pin the console uses, in one place, per board. The numbers are
   ESP32-S3 GPIOs. Change them here and nowhere else; the README has the same
   tables in prose. The board is chosen in menuconfig (Hocus Pocket console,
   Board) or by building with ./build.sh <board>. A pin a board does not have
   is -1. */
#ifndef HOCUS_PINS_H
#define HOCUS_PINS_H
#include "sdkconfig.h"

#if CONFIG_HOCUS_BOARD_ES3N28P
/* ===== LCDWIKI ES3N28P (no touch) and ES3C28P (capacitive touch) =====
   An ESP32-S3 with 16 MB flash and 8 MB PSRAM behind a 2.8 inch 240 by 320
   IPS panel, ILI9341V, on SPI; an ES8311 codec and a small amplifier; a
   microSD slot; a WS2812; a battery charger. The board uses nearly every
   GPIO itself (2, 3, 14 and 21 are the only free ones), so the ten buttons
   are not on GPIO here: the pad is a Bluetooth keyboard, and the BOOT key
   stands in for Start. */
#define HOCUS_BOARD_NAME    "ES3N28P"

/* Display. Reset is tied to the chip's own reset, so there is no pin; the
   backlight is on when its pin is high. MISO is wired, which lets the
   firmware read the panel's ID at boot. */
#define HOCUS_LCD_ILI9341   1
#define PIN_LCD_SCL      12
#define PIN_LCD_SDA      11
#define PIN_LCD_MISO     13
#define PIN_LCD_CS       10
#define PIN_LCD_DC       46
#define PIN_LCD_RST      (-1)
#define PIN_LCD_BL       45

/* No button pins. BOOT (GPIO 0) is free once the chip has started. */
#define HOCUS_GPIO_BUTTONS  0
#define PIN_BTN_BOOT     0

/* The MCP23017 button pad (menuconfig HOCUS_MCP23017_PAD), on the I2C bus
   below. Each is the expander bit of a console button: 0 to 7 are GPA0 to
   GPA7, 8 to 15 are GPB0 to GPB7; -1 is a button not wired. The face
   buttons follow an Xbox layout pad by position: Y on top is D, X on the
   left is C, B on the right is B, A at the bottom is A. GPA7 (7) and GPB7
   (15) are outputs only on current MCP23017s, so they are left free. */
#define MCP_PIN_UP       0
#define MCP_PIN_DOWN     1
#define MCP_PIN_LEFT     2
#define MCP_PIN_RIGHT    3
#define MCP_PIN_A        4
#define MCP_PIN_B        5
#define MCP_PIN_C        6       /* X */
#define MCP_PIN_D        8       /* Y */
#define MCP_PIN_START    9
#define MCP_PIN_SELECT   10
/* The expander's interrupt, ITA or ITB (both carry every pin), on one of
   the free RTC-capable GPIOs: any button then wakes the console from deep
   sleep. -1 if it is not wired; then RST wakes it. */
#define PIN_MCP_INT      14

/* The battery's voltage, through the board's divider (BATT_DIVIDER to 1). */
#define PIN_BATT_ADC     9
#define BATT_DIVIDER     2

/* One WS2812. */
#define PIN_LED_A        42
#define PIN_LED_B        (-1)

/* Sound: ES8311 on I2C (shared with the touch controller on the ES3C28P)
   and I2S, and the amplifier's enable, which is on when low. */
#define PIN_I2C_SDA      16
#define PIN_I2C_SCL      15
#define PIN_I2S_MCLK     4
#define PIN_I2S_BCLK     5
#define PIN_I2S_LRCK     7
#define PIN_I2S_DOUT     8
#define PIN_I2S_DIN      6
#define PIN_AMP_EN       1
#define HOCUS_VOLUME        75      /* per cent, the codec's output volume */
#define HOCUS_AUDIO_SELFTEST 0      /* 1: at boot, play a tone and listen for it with the microphone */

/* The microSD slot, four data lines. The music lives on the card. */
#define PIN_SD_CLK       38
#define PIN_SD_CMD       40
#define PIN_SD_D0        39
#define PIN_SD_D1        41
#define PIN_SD_D2        48
#define PIN_SD_D3        47

/* Display tuning. An ILI9341 scans the other way round from an ST7789, so
   landscape is the swap with both mirrors off, or with both on for the
   board held the other way up. The panel is IPS, so inverted, and BGR.
   40 MHz is the safe clock. 80 is tried at boot (noise written at 80, read
   back over MISO, compared, sixteen times) and used only if every round is
   clean; on the board on the desk about half of them are not, so it runs
   at 40. */
#define HOCUS_LCD_HZ        (40 * 1000 * 1000)
#define HOCUS_LCD_HZ_FAST   (80 * 1000 * 1000)
#define HOCUS_LCD_SWAP_XY   1
#define HOCUS_LCD_MIRROR_X  0
#define HOCUS_LCD_MIRROR_Y  0
#define HOCUS_LCD_INVERT    1
#define HOCUS_LCD_BGR       1

/* A keyboard drives the menu, so nothing starts on its own. */
#define HOCUS_AUTOSTART_SLOT  0
#define HOCUS_AUTOSTART_TICKS 600

#else
/* ===== ESP32-S3 DevKitC with the GMT020-02 panel ===== */
#define HOCUS_BOARD_NAME    "DEVKITC"

/* Display: ST7789 class 240 by 320 SPI TFT (GMT020-02), seven pins. SCL, SDA
   and CS sit on the S3's FSPI IOMUX pins (12, 11, 10), which is what lets the
   clock run above 26 MHz. VCC to 3V3, GND to GND. No backlight pin. */
#define HOCUS_LCD_ILI9341   0
#define PIN_LCD_SCL      12
#define PIN_LCD_SDA      11
#define PIN_LCD_MISO     (-1)
#define PIN_LCD_CS       10
#define PIN_LCD_DC        9
#define PIN_LCD_RST      14
#define PIN_LCD_BL       (-1)

/* Buttons, one GPIO each to ground, internal pull-ups, active low. */
#define HOCUS_GPIO_BUTTONS  1
#define PIN_BTN_BOOT     (-1)
#define PIN_BTN_UP     4
#define PIN_BTN_DOWN   5
#define PIN_BTN_LEFT   6
#define PIN_BTN_RIGHT  7
#define PIN_BTN_A     15
#define PIN_BTN_B     16
#define PIN_BTN_C     17
#define PIN_BTN_START 18
#define PIN_BTN_SELECT 8
#define PIN_BTN_D     (-1)   /* the fourth face button: not wired on this board yet */
#define PIN_MCP_INT   (-1)   /* no MCP23017 pad on this board */
#define PIN_BATT_ADC  (-1)   /* no battery */
#define BATT_DIVIDER  1

/* The devkit's own RGB LED: GPIO 48 on the v1.0 board, 38 on v1.1. */
#define PIN_LED_A     38
#define PIN_LED_B     48

/* No codec on the devkit; an I2S amplifier is not wired yet. */
#define PIN_I2C_SDA      (-1)
#define PIN_I2C_SCL      (-1)
#define PIN_I2S_MCLK     (-1)
#define PIN_I2S_BCLK     (-1)
#define PIN_I2S_LRCK     (-1)
#define PIN_I2S_DOUT     (-1)
#define PIN_I2S_DIN      (-1)
#define PIN_AMP_EN       (-1)
#define HOCUS_VOLUME        75
#define HOCUS_AUDIO_SELFTEST 0

/* No SD slot on the devkit, so no music. */
#define PIN_SD_CLK       (-1)
#define PIN_SD_CMD       (-1)
#define PIN_SD_D0        (-1)
#define PIN_SD_D1        (-1)
#define PIN_SD_D2        (-1)
#define PIN_SD_D3        (-1)

/* Display tuning. The panel is 240 wide by 320 tall in its own frame; the
   console draws 320 by 240, so the axes are swapped and one is mirrored.
   If the corner letters on the test screen come out in the wrong corners,
   flip the mirrors; if the colours are negatives, flip HOCUS_LCD_INVERT; if
   red and blue are swapped, flip HOCUS_LCD_BGR. 40 MHz is the safe clock; 80
   is worth trying once the picture is right. */
#define HOCUS_LCD_HZ        (40 * 1000 * 1000)
#define HOCUS_LCD_SWAP_XY   1
#define HOCUS_LCD_MIRROR_X  1
#define HOCUS_LCD_MIRROR_Y  0
#define HOCUS_LCD_INVERT    1
#define HOCUS_LCD_BGR       0

/* Until buttons are wired the menu cannot be driven, so the shell launches
   this slot after ten idle seconds on the menu; the screen then shows the
   boot screen, the menu and the test cartridge in turn. 0 turns it off. */
#define HOCUS_AUTOSTART_SLOT  1
#define HOCUS_AUTOSTART_TICKS 600
#endif

#endif
