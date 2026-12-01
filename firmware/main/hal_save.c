#include <string.h>
#include "nvs_flash.h"
#include "nvs.h"
#include "esp_log.h"
#include "hal_save.h"

static const char *TAG = "save";
static nvs_handle_t nvs;

void hal_save_init(void)
{
    esp_err_t err = nvs_flash_init();
    if (err == ESP_ERR_NVS_NO_FREE_PAGES || err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_LOGW(TAG, "NVS partition reset (%s)", esp_err_to_name(err));
        ESP_ERROR_CHECK(nvs_flash_erase());
        err = nvs_flash_init();
    }
    ESP_ERROR_CHECK(err);
    ESP_ERROR_CHECK(nvs_open("hocuspocket", NVS_READWRITE, &nvs));
}

int hal_save_read(const char *id, uint8_t *blob256)
{
    size_t len = 256;
    memset(blob256, 0, 256);
    esp_err_t err = nvs_get_blob(nvs, id, blob256, &len);
    if (err == ESP_ERR_NVS_NOT_FOUND) return 0;
    if (err != ESP_OK) { ESP_LOGW(TAG, "read %s: %s", id, esp_err_to_name(err)); memset(blob256, 0, 256); return 0; }
    return 1;
}

int hal_save_write(const char *id, const uint8_t *blob256)
{
    esp_err_t err = nvs_set_blob(nvs, id, blob256, 256);
    if (err == ESP_OK) err = nvs_commit(nvs);
    if (err != ESP_OK) { ESP_LOGW(TAG, "write %s: %s", id, esp_err_to_name(err)); return 0; }
    return 1;
}
