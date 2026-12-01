/* Sound out: the console's mixer (console/snd.c) rendered by a task on core
   0 and sent over I2S to the board's codec. On the ES3N28P that is an
   ES8311, set up over I2C, with a small amplifier behind it whose enable
   pin is on when low. A board with no I2S pins has no sound and this file
   is empty for it. */
#include "sdkconfig.h"
#include "pins.h"
#include "hal_audio.h"

#if PIN_I2S_BCLK >= 0
#include <math.h>
#include <string.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "driver/i2s_std.h"
#include "driver/i2c_master.h"
#include "driver/gpio.h"
#include "esp_log.h"
#include "esp_codec_dev.h"
#include "esp_codec_dev_defaults.h"
#include "es8311_codec.h"
#include "snd.h"
#include "hal_i2c.h"

static const char *TAG = "audio";

#define BLOCK 256                 /* samples a turn of the mixer: 11.6 ms at 22.05 kHz */

static esp_codec_dev_handle_t dev;
static int volume = HOCUS_VOLUME;

static void mixer_task(void *arg)
{
    static int16_t mono[BLOCK];
    for (;;) {
        snd_mix(mono, BLOCK);
        /* Blocks until the DMA has room, which is what paces the task. */
        esp_codec_dev_write(dev, mono, sizeof mono);
    }
}

#if HOCUS_AUDIO_SELFTEST
/* Does the speaker sound, and which level of the amplifier's pin turns it
   on? A 1 kHz square goes out while the board's microphone listens, once
   with the pin low and once with it high, and the 1 kHz content of what
   came back is logged for each. With no speaker the two read the same. */
static float tone_heard(void)
{
    static int16_t out[BLOCK], in[BLOCK];
    const float w = 2.0f * 3.14159265f * 1000.0f / SND_RATE, coeff = 2.0f * cosf(w);
    float s1 = 0, s2 = 0, total = 0;
    uint32_t phase = 0, step = (uint32_t)(((uint64_t)1000 << 32) / SND_RATE);
    for (int b = 0; b < 24; b++) {
        for (int i = 0; i < BLOCK; i++) { out[i] = phase < 0x80000000u ? 9000 : -9000; phase += step; }
        esp_codec_dev_write(dev, out, sizeof out);
        esp_codec_dev_read(dev, in, sizeof in);
        if (b < 8) continue;                      /* let the amplifier and the microphone settle */
        for (int i = 0; i < BLOCK; i++) {
            float s = in[i] + coeff * s1 - s2;
            s2 = s1; s1 = s;
            total += (float)in[i] * in[i];
        }
    }
    float power = s1 * s1 + s2 * s2 - coeff * s1 * s2;
    ESP_LOGI(TAG, "  1 kHz power %.3g, total %.3g", power, total);
    return power;
}

static void selftest(void)
{
    esp_codec_dev_set_in_gain(dev, 30.0);
    for (int level = 0; level < 2; level++) {
        gpio_set_level(PIN_AMP_EN, level);
        vTaskDelay(pdMS_TO_TICKS(100));
        ESP_LOGI(TAG, "self test, amplifier pin %s:", level ? "high" : "low");
        tone_heard();
    }
    gpio_set_level(PIN_AMP_EN, 0);
}
#endif

void hal_audio_init(void)
{
    /* The bus is shared with the MCP23017 button pad (hal_i2c.c). */
    i2c_master_bus_handle_t bus = hal_i2c_bus();
    if (!bus) { ESP_LOGW(TAG, "no I2C bus: no sound"); return; }
    if (i2c_master_probe(bus, ES8311_CODEC_DEFAULT_ADDR >> 1, 100) != ESP_OK) {
        ESP_LOGW(TAG, "no ES8311 answered on I2C (SDA %d, SCL %d): no sound", PIN_I2C_SDA, PIN_I2C_SCL);
        return;
    }

    i2s_chan_handle_t tx = NULL, rx = NULL;
    i2s_chan_config_t chan_cfg = I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_0, I2S_ROLE_MASTER);
    chan_cfg.auto_clear = true;
    chan_cfg.dma_desc_num = 4;                    /* about 46 ms in the DMA: an effect is heard within three ticks */
    chan_cfg.dma_frame_num = BLOCK;
    if (i2s_new_channel(&chan_cfg, &tx, &rx) != ESP_OK) { ESP_LOGW(TAG, "no I2S channel: no sound"); return; }
    i2s_std_config_t std = {
        .clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(SND_RATE),
        .slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_MONO),
        .gpio_cfg = {
            .mclk = PIN_I2S_MCLK, .bclk = PIN_I2S_BCLK, .ws = PIN_I2S_LRCK,
            .dout = PIN_I2S_DOUT, .din = PIN_I2S_DIN,
        },
    };
    ESP_ERROR_CHECK(i2s_channel_init_std_mode(tx, &std));
    ESP_ERROR_CHECK(i2s_channel_init_std_mode(rx, &std));
    ESP_ERROR_CHECK(i2s_channel_enable(tx));
    ESP_ERROR_CHECK(i2s_channel_enable(rx));

    audio_codec_i2s_cfg_t i2s_cfg = { .port = I2S_NUM_0, .tx_handle = tx, .rx_handle = rx };
    audio_codec_i2c_cfg_t i2c_cfg = { .port = I2C_NUM_0, .addr = ES8311_CODEC_DEFAULT_ADDR, .bus_handle = bus };
    es8311_codec_cfg_t es = {
        .ctrl_if = audio_codec_new_i2c_ctrl(&i2c_cfg),
        .gpio_if = audio_codec_new_gpio(),
        .codec_mode = ESP_CODEC_DEV_WORK_MODE_BOTH,
        .pa_pin = PIN_AMP_EN,
        .pa_reverted = true,                      /* the amplifier is on when its pin is low */
        .master_mode = false,
        .use_mclk = true,
        .hw_gain = { .pa_voltage = 5.0, .codec_dac_voltage = 3.3 },
    };
    const audio_codec_if_t *codec = es.ctrl_if ? es8311_codec_new(&es) : NULL;
    if (!codec) { ESP_LOGW(TAG, "the ES8311 did not set up: no sound"); return; }
    esp_codec_dev_cfg_t dev_cfg = {
        .dev_type = ESP_CODEC_DEV_TYPE_IN_OUT,
        .codec_if = codec,
        .data_if = audio_codec_new_i2s_data(&i2s_cfg),
    };
    dev = esp_codec_dev_new(&dev_cfg);
    esp_codec_dev_sample_info_t fs = { .sample_rate = SND_RATE, .channel = 1, .bits_per_sample = 16 };
    if (!dev || esp_codec_dev_open(dev, &fs) != ESP_CODEC_DEV_OK) { ESP_LOGW(TAG, "the codec did not open: no sound"); dev = NULL; return; }
    esp_codec_dev_set_out_vol(dev, volume);
#if HOCUS_AUDIO_SELFTEST
    selftest();
#endif
    xTaskCreatePinnedToCore(mixer_task, "mixer", 4096, NULL, 6, NULL, 0);
    ESP_LOGI(TAG, "ES8311 at %d Hz mono: MCLK %d BCLK %d LRCK %d DOUT %d, amplifier on GPIO %d, volume %d",
             SND_RATE, PIN_I2S_MCLK, PIN_I2S_BCLK, PIN_I2S_LRCK, PIN_I2S_DOUT, PIN_AMP_EN, volume);
}

int hal_audio_ready(void) { return dev != NULL; }

/* The amplifier is on when its pin is low, so off is high; hal_power.c holds
   it there through deep sleep. */
void hal_audio_off(void)
{
    if (dev) esp_codec_dev_set_out_mute(dev, true);
    if (PIN_AMP_EN >= 0) gpio_set_level(PIN_AMP_EN, 1);
}

/* How loud the room is to the board's microphone over ms milliseconds: the
   RMS of what it hears about its own mean, in 16-bit units. With the
   speaker a few centimetres away that is a way to tell, with no ear on the
   desk, whether the console is making sound. -1 with no codec. */
int hal_audio_listen(int ms)
{
    static int16_t in[BLOCK];
    if (!dev) return -1;
    esp_codec_dev_set_in_gain(dev, 30.0);
    int64_t sum = 0, sq = 0;
    int n = 0;
    for (int left = ms * SND_RATE / 1000; left > 0; left -= BLOCK) {
        if (esp_codec_dev_read(dev, in, sizeof in) != ESP_CODEC_DEV_OK) return -1;
        for (int i = 0; i < BLOCK; i++) { sum += in[i]; sq += (int32_t)in[i] * in[i]; }
        n += BLOCK;
    }
    if (!n) return -1;
    int64_t mean = sum / n, var = sq / n - mean * mean;
    int r = 0;
    while ((int64_t)(r + 1) * (r + 1) <= var) r++;
    return r;
}

void hal_audio_volume(int percent)
{
    volume = percent < 0 ? 0 : (percent > 100 ? 100 : percent);
    if (dev) esp_codec_dev_set_out_vol(dev, volume);
}

#else
void hal_audio_init(void) {}
int hal_audio_ready(void) { return 0; }
void hal_audio_off(void) {}
int hal_audio_listen(int ms) { (void)ms; return -1; }
void hal_audio_volume(int percent) { (void)percent; }
#endif
