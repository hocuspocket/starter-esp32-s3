#include "esp_log.h"
#include "pins.h"
#include "hal_i2c.h"

static i2c_master_bus_handle_t bus;
static int tried;

/* Called from app_main only (hal_input_init, then hal_audio_init), so the
   first call needs no lock. */
i2c_master_bus_handle_t hal_i2c_bus(void)
{
    if (tried) return bus;
    tried = 1;
    if (PIN_I2C_SDA < 0 || PIN_I2C_SCL < 0) return NULL;
    i2c_master_bus_config_t cfg = {
        .i2c_port = I2C_NUM_0,
        .sda_io_num = PIN_I2C_SDA,
        .scl_io_num = PIN_I2C_SCL,
        .clk_source = I2C_CLK_SRC_DEFAULT,
        .glitch_ignore_cnt = 7,
        .flags.enable_internal_pullup = true,
    };
    if (i2c_new_master_bus(&cfg, &bus) != ESP_OK) {
        ESP_LOGW("i2c", "no I2C bus on SDA %d, SCL %d", PIN_I2C_SDA, PIN_I2C_SCL);
        bus = NULL;
    }
    return bus;
}
