/* The MCP23017 button pad on the I2C bus (menuconfig HOCUS_MCP23017_PAD): ten
   buttons on an I/O expander, polled by a task on core 0. Without the option
   both calls do nothing. */
#ifndef HOCUS_HAL_MCP_H
#define HOCUS_HAL_MCP_H
#include <stdint.h>

void hal_mcp_init(void);
uint16_t hal_mcp_buttons(void);   /* BTN_BIT mask, raw: hal_input_read debounces it */
int hal_mcp_present(void);        /* the expander answered its last read */

#endif
