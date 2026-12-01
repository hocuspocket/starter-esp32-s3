# The cartridges, each a directory under ../cartridges, written there by
# tools/jsc from games/<id>/game.js (npm run jsc -- <id>).
set(CARTS ../cartridges)
idf_component_register(
    SRCS "main.c" "hal_video.c" "hal_audio.c" "hal_sd.c" "hal_input.c" "hal_kbd.c" "hid_map.c" "hal_save.c" "hal_i2c.c" "hal_mcp.c" "hal_power.c" "hal_batt.c" "batt_ui.c"
         "../console/console.c" "../console/shell.c" "../console/snd.c" "../console/adpcm.c" "../console/testcart.c"
         "../console/jsc_rt.c"
         "${CARTS}/scarf-trick/scarf_trick.c" "${CARTS}/scarf-trick/assets.c"
    INCLUDE_DIRS "." "../console" "${CARTS}/scarf-trick"
    PRIV_REQUIRES esp_lcd esp_driver_spi esp_driver_gpio esp_driver_i2s esp_driver_i2c esp_adc esp_driver_usb_serial_jtag esp_driver_sdmmc sdmmc fatfs vfs esp_rom esp_timer spi_flash nvs_flash bt)

# Cartridges written by tools/jsc carry JavaScript's integer wrap: two's complement
# overflow is defined for them, as it is in the JavaScript they come from.
set_source_files_properties("${CARTS}/scarf-trick/scarf_trick.c" PROPERTIES COMPILE_OPTIONS "-fwrapv")
