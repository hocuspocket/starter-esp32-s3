# Hocus Pocket firmware for the ESP32-S3 console.
cmake_minimum_required(VERSION 3.16)
include($ENV{IDF_PATH}/tools/cmake/project.cmake)

# The image's version is package.json's (sdkconfig.defaults says why).
file(READ "${CMAKE_CURRENT_LIST_DIR}/../package.json" package_json)
string(JSON PROJECT_VER GET "${package_json}" version)
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${CMAKE_CURRENT_LIST_DIR}/../package.json")

project(hocuspocket)
