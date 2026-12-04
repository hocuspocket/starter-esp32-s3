# The cartridges, each a directory under ../cartridges, written there by
# tools/jsc from games/<id>/game.js (npm run jsc -- <id>). Which ones are built
# is the list in hocus.json; tools/carts.js writes it here (npm run carts).
include("${CMAKE_CURRENT_LIST_DIR}/../cartridges/cart_list.cmake")
idf_component_register(
    SRCS "main.c" "hal_video.c" "hal_audio.c" "hal_sd.c" "hal_input.c" "hal_kbd.c" "hid_map.c" "hal_save.c" "hal_i2c.c" "hal_mcp.c" "hal_power.c" "hal_batt.c" "batt_ui.c"
         "../console/console.c" "../console/shell.c" "../console/snd.c" "../console/adpcm.c" "../console/testcart.c"
         "../console/jsc_rt.c"
         ${HOCUS_CART_SRCS}
    INCLUDE_DIRS "." "../console" ${HOCUS_CART_DIRS}
    PRIV_REQUIRES esp_lcd esp_driver_spi esp_driver_gpio esp_driver_i2s esp_driver_i2c esp_adc esp_driver_usb_serial_jtag esp_driver_sdmmc sdmmc fatfs vfs esp_rom esp_timer spi_flash nvs_flash bt)

# Cartridges written by tools/jsc carry JavaScript's integer wrap: two's complement
# overflow is defined for them, as it is in the JavaScript they come from.
# A trigraph in a cartridge is an error: tools/jsc writes every "?" in a string as
# an octal escape, so one could only come from C that jsc did not write.
set_source_files_properties(${HOCUS_CART_SRCS} PROPERTIES COMPILE_OPTIONS "-Werror=trigraphs")
set_source_files_properties(${HOCUS_CART_WRAPV} PROPERTIES COMPILE_OPTIONS "-fwrapv;-Werror=trigraphs")

# A board's sdkconfig from before the version came from package.json would
# still take it from the config, and the image would carry a stale version.
if(CONFIG_APP_PROJECT_VER_FROM_CONFIG)
    message(FATAL_ERROR "this board's sdkconfig takes the version from the config, not package.json: delete firmware/sdkconfig.<board> once and build again")
endif()

# Keep the tape parser and all protocol strings out of release builds.
if(CONFIG_HOCUS_TAPE)
    target_sources(${COMPONENT_LIB} PRIVATE "../console/tape.c")
endif()
