/* Sound out: a task renders console/snd.c's mixer and sends it to the
   board's codec. Nothing happens on a board with no I2S pins in pins.h. */
#ifndef HOCUS_HAL_AUDIO_H
#define HOCUS_HAL_AUDIO_H

void hal_audio_init(void);
int  hal_audio_ready(void);            /* a codec answered and the mixer is running */
void hal_audio_volume(int percent);    /* 0 to 100 */
void hal_audio_off(void);              /* before deep sleep: the amplifier off */
int  hal_audio_listen(int ms);        /* the microphone's level over ms, RMS; -1 with no codec */

#endif
