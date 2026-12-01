/* The board's one I2C bus, shared by the ES8311 codec and the MCP23017
   button pad. Made on the first call, the same handle after; NULL on a
   board with no I2C pins or if the bus could not be made. */
#ifndef HOCUS_HAL_I2C_H
#define HOCUS_HAL_I2C_H
#include "driver/i2c_master.h"

i2c_master_bus_handle_t hal_i2c_bus(void);

#endif
