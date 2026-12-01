/* The SD card: mounted as FAT at /sd, the music read from it, and files put
   on it over the serial port. A board with no SD pins in pins.h has none of
   this.

   What is on the card (tools/build-music.js makes it, tools/sd-sync.py puts
   it there):

     /sd/hocuspocket/<cartridge id>/<track>.wav     a cartridge's music
     /sd/hocuspocket/shell/menu.wav                 the menu's

   A track is IMA ADPCM in a WAV file, mono, 22.05 kHz (console/adpcm.h).
   <track> is the last part of the name the cartridge gives snd_music with
   its extension dropped: "audio/theme.mp3" and "theme" are both theme.wav. */
#include "sdkconfig.h"
#include "pins.h"
#include "hal_sd.h"

#if PIN_SD_CLK >= 0
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#include <dirent.h>
#include <unistd.h>
#include <sys/stat.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_log.h"
#include "esp_heap_caps.h"
#include "esp_rom_crc.h"
#include "esp_vfs_fat.h"
#include "sdmmc_cmd.h"
#include "driver/sdmmc_host.h"
#include "driver/usb_serial_jtag.h"
#include "adpcm.h"
#include "snd.h"
#include "shell.h"

static const char *TAG = "sd";
#define MOUNT "/sd"
#define ROOT  MOUNT "/hocuspocket"

static sdmmc_card_t *card;

/* ===== THE MUSIC =====
   A task reads the track a block at a time and decodes it into a ring of
   samples; the mixer takes them out. The ring holds about three quarters of
   a second, which is what rides out a slow read. The cartridge's side only
   leaves a note of what it wants. */
#define RING 16384                               /* samples, a power of two */
static int16_t *ring;
static volatile uint32_t ring_head, ring_tail;   /* head: the reader task, tail: the mixer */
static portMUX_TYPE ring_lock = portMUX_INITIALIZER_UNLOCKED;
static volatile uint32_t short_samples;           /* asked for by the mixer and not there */
static char want_path[96];                       /* "" for nothing */
static volatile uint32_t want_gen, rewind_gen;
static TaskHandle_t music_task;

static void stream_open(const char *name)
{
    char path[96] = "";
    if (name && *name) {
        const cart_t *g = shell_running();
        const char *base = strrchr(name, '/');
        base = base ? base + 1 : name;
        const char *dot = strrchr(base, '.');
        int len = dot ? (int)(dot - base) : (int)strlen(base);
        snprintf(path, sizeof path, ROOT "/%s/%.*s.wav", g ? g->id : "shell", len, base);
    }
    taskENTER_CRITICAL(&ring_lock);
    memcpy(want_path, path, sizeof want_path);
    want_gen++;
    taskEXIT_CRITICAL(&ring_lock);
    if (music_task) xTaskNotifyGive(music_task);
}

static void stream_rewind(void)
{
    rewind_gen++;
    if (music_task) xTaskNotifyGive(music_task);
}

static int stream_read(int16_t *out, int n)
{
    int got = 0;
    taskENTER_CRITICAL(&ring_lock);
    uint32_t have = ring_head - ring_tail;
    if ((uint32_t)n > have) n = (int)have;
    for (; got < n; got++) out[got] = ring[(ring_tail + (uint32_t)got) & (RING - 1)];
    ring_tail += (uint32_t)got;
    taskEXIT_CRITICAL(&ring_lock);
    return got;
}

/* The mixer's read: what it asked for and did not get is counted, so a card
   too slow for the music shows in the log and not only in the ear. */
static int stream_read_counted(int16_t *out, int n)
{
    int got = stream_read(out, n);
    if (got < n) short_samples += (uint32_t)(n - got);
    return got;
}

static const snd_stream_t STREAM = { stream_open, stream_rewind, stream_read_counted };

static void ring_empty(void)
{
    taskENTER_CRITICAL(&ring_lock);
    ring_tail = ring_head;
    taskEXIT_CRITICAL(&ring_lock);
}

static void music_reader(void *arg)
{
    static uint8_t block[2048];
    static int16_t pcm[4096];
    FILE *f = NULL;
    adpcm_wav_t w = {0};
    uint32_t gen = 0, rew = 0, left = 0, done = 0;
    TickType_t settled = 0, told = 0;
    char path[96];
    for (;;) {
        /* A track's first moments are short by nature: the ring starts
           empty. After that, any shortfall is the card not keeping up. */
        if (f && xTaskGetTickCount() - settled > pdMS_TO_TICKS(1000)) {
            if (short_samples && xTaskGetTickCount() - told > pdMS_TO_TICKS(5000)) {
                ESP_LOGW(TAG, "music: %u samples short since the last report (the card did not keep up)", (unsigned)short_samples);
                short_samples = 0;
                told = xTaskGetTickCount();
            }
        } else short_samples = 0;
        if (gen != want_gen) {
            taskENTER_CRITICAL(&ring_lock);
            gen = want_gen;
            memcpy(path, want_path, sizeof path);
            taskEXIT_CRITICAL(&ring_lock);
            rew = rewind_gen;
            if (f) { fclose(f); f = NULL; }
            ring_empty();
            if (path[0]) {
                f = fopen(path, "rb");
                int n = f ? (int)fread(block, 1, 512, f) : 0;
                if (!f) ESP_LOGW(TAG, "music: no %s", path);
                else if (!adpcm_wav_parse(block, n, &w) || w.block_bytes > sizeof block || w.block_samples > sizeof pcm / 2) {
                    ESP_LOGW(TAG, "music: %s is not a mono IMA ADPCM WAV the console can play", path);
                    fclose(f); f = NULL;
                } else {
                    if (w.rate != SND_RATE) ESP_LOGW(TAG, "music: %s is at %u Hz, the console plays %d", path, (unsigned)w.rate, SND_RATE);
                    fseek(f, (long)w.data_offset, SEEK_SET);
                    left = w.data_bytes; done = 0;
                    settled = xTaskGetTickCount();
                    ESP_LOGI(TAG, "music: %s, %u s", path, (unsigned)((w.samples ? w.samples : w.data_bytes * 2) / w.rate));
                }
            }
        }
        if (f && rew != rewind_gen) {
            rew = rewind_gen;
            fseek(f, (long)w.data_offset, SEEK_SET);
            left = w.data_bytes; done = 0;
            ring_empty();
        }
        /* Keep the ring topped up; sleep when it is full or there is no track. */
        if (!f || RING - (ring_head - ring_tail) < w.block_samples) {
            ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(f ? 20 : 500));
            continue;
        }
        if (left == 0) {                          /* the end: a track loops */
            fseek(f, (long)w.data_offset, SEEK_SET);
            left = w.data_bytes; done = 0;
        }
        int want = left < w.block_bytes ? (int)left : w.block_bytes;
        if ((int)fread(block, 1, (size_t)want, f) != want) {
            ESP_LOGW(TAG, "music: read failed in %s", path);
            fclose(f); f = NULL;
            continue;
        }
        left -= (uint32_t)want;
        int n = adpcm_block(block, want, pcm);
        if (w.samples && done + (uint32_t)n > w.samples) n = (int)(w.samples - done);   /* the last block's padding */
        done += (uint32_t)n;
        uint32_t h = ring_head;
        for (int i = 0; i < n; i++) ring[(h + (uint32_t)i) & (RING - 1)] = pcm[i];
        taskENTER_CRITICAL(&ring_lock);
        if (gen == want_gen && rew == rewind_gen) ring_head = h + (uint32_t)n;   /* a track that was just dropped leaves nothing behind */
        taskEXIT_CRITICAL(&ring_lock);
    }
}

/* ===== FILES OVER THE SERIAL PORT =====
   tools/sd-sync.py talks to this. A command is a line starting with '!',
   every answer a line starting with "SD: ". Paths are under /sd.

     !put <bytes> <path>   then the bytes, raw, in pieces of up to 4096;
                           "SD: go", "SD: ack <so far>" after each piece,
                           "SD: done <crc32> <bytes>" at the end
     !crc <path>           "SD: crc <crc32> <bytes>" or "SD: none"
     !ls <path>            "SD: ls <bytes> <name>" for each, then "SD: end"
     !rm <path>            "SD: ok" or "SD: error ..."
     !df                   "SD: df <total KB> <free KB>" */
#define PIECE 4096

static void make_parents(char *path)
{
    for (char *p = path + strlen(MOUNT) + 1; *p; p++) {
        if (*p != '/') continue;
        *p = 0;
        mkdir(path, 0775);
        *p = '/';
    }
}

static int full_path(const char *rel, char *out, size_t n)
{
    while (*rel == ' ' || *rel == '/') rel++;
    if (strstr(rel, "..")) return 0;
    snprintf(out, n, MOUNT "/%s", rel);
    size_t len = strlen(out);
    while (len > strlen(MOUNT) + 1 && (out[len - 1] == '/' || out[len - 1] == ' ' || out[len - 1] == '\r')) out[--len] = 0;
    return 1;
}

static void cmd_put(const char *args)
{
    char path[128];
    char *end = NULL;
    unsigned long size = strtoul(args, &end, 10);
    if (end == args || !full_path(end, path, sizeof path) || strlen(path) <= strlen(MOUNT) + 1) { printf("SD: error usage: !put <bytes> <path>\n"); return; }
    uint8_t *buf = heap_caps_malloc(PIECE, MALLOC_CAP_8BIT);
    make_parents(path);
    FILE *f = buf ? fopen(path, "wb") : NULL;
    if (!f) { printf("SD: error cannot write %s\n", path); free(buf); return; }
    printf("SD: go\n");
    fflush(stdout);
    uint32_t crc = 0;
    unsigned long got = 0;
    int ok = 1;
    while (got < size && ok) {
        int want = size - got < PIECE ? (int)(size - got) : PIECE, have = 0;
        /* Five quiet seconds and the computer has gone away. */
        for (int idle = 0; have < want && idle < 50;) {
            int n = usb_serial_jtag_read_bytes(buf + have, (uint32_t)(want - have), pdMS_TO_TICKS(100));
            if (n > 0) { have += n; idle = 0; } else idle++;
        }
        if (have < want) { ok = 0; break; }
        if (fwrite(buf, 1, (size_t)want, f) != (size_t)want) { ok = 0; break; }
        crc = esp_rom_crc32_le(crc, buf, (uint32_t)want);
        got += (unsigned long)want;
        printf("SD: ack %lu\n", got);
        fflush(stdout);
    }
    fclose(f);
    free(buf);
    if (ok) printf("SD: done %08x %lu\n", (unsigned)crc, got);
    else { unlink(path); printf("SD: error the transfer stopped at %lu of %lu bytes\n", got, size); }
}

static void cmd_crc(const char *args)
{
    char path[128];
    uint8_t *buf = heap_caps_malloc(PIECE, MALLOC_CAP_8BIT);
    FILE *f = (buf && full_path(args, path, sizeof path)) ? fopen(path, "rb") : NULL;
    if (!f) { printf("SD: none\n"); free(buf); return; }
    uint32_t crc = 0;
    unsigned long total = 0;
    for (size_t n; (n = fread(buf, 1, PIECE, f)) > 0; total += n) crc = esp_rom_crc32_le(crc, buf, (uint32_t)n);
    fclose(f);
    free(buf);
    printf("SD: crc %08x %lu\n", (unsigned)crc, total);
}

static void cmd_ls(const char *args)
{
    char path[128], item[400];
    if (!full_path(args, path, sizeof path)) { printf("SD: end\n"); return; }
    DIR *d = opendir(path);
    for (struct dirent *e; d && (e = readdir(d));) {
        struct stat st;
        snprintf(item, sizeof item, "%s/%s", path, e->d_name);
        long size = (stat(item, &st) == 0 && !S_ISDIR(st.st_mode)) ? (long)st.st_size : -1;
        printf("SD: ls %ld %s\n", size, e->d_name);
    }
    if (d) closedir(d);
    printf("SD: end\n");
}

void hal_sd_command(const char *line)
{
    if (!card) { printf("SD: error no card\n"); return; }
    if (strncmp(line, "put ", 4) == 0) cmd_put(line + 4);
    else if (strncmp(line, "crc ", 4) == 0) cmd_crc(line + 4);
    else if (strncmp(line, "ls", 2) == 0) cmd_ls(line + 2);
    else if (strncmp(line, "rm ", 3) == 0) {
        char path[128];
        printf(full_path(line + 3, path, sizeof path) && unlink(path) == 0 ? "SD: ok\n" : "SD: error not removed\n");
    } else if (strncmp(line, "df", 2) == 0) {
        uint64_t total = 0, free_bytes = 0;
        esp_vfs_fat_info(MOUNT, &total, &free_bytes);
        printf("SD: df %lu %lu\n", (unsigned long)(total / 1024), (unsigned long)(free_bytes / 1024));
    } else printf("SD: error unknown command\n");
    fflush(stdout);
}

/* ===== MOUNT ===== */
void hal_sd_init(void)
{
    esp_vfs_fat_sdmmc_mount_config_t mount = {
        /* A card the console cannot read is made into one it can: the card
           is the console's, for its music. */
        .format_if_mount_failed = true,
        .max_files = 4,
        .allocation_unit_size = 16 * 1024,
    };
    sdmmc_host_t host = SDMMC_HOST_DEFAULT();
    host.max_freq_khz = SDMMC_FREQ_HIGHSPEED;
    sdmmc_slot_config_t slot = SDMMC_SLOT_CONFIG_DEFAULT();
    slot.width = 4;
    slot.clk = PIN_SD_CLK; slot.cmd = PIN_SD_CMD;
    slot.d0 = PIN_SD_D0; slot.d1 = PIN_SD_D1; slot.d2 = PIN_SD_D2; slot.d3 = PIN_SD_D3;
    slot.flags |= SDMMC_SLOT_FLAG_INTERNAL_PULLUP;
    esp_err_t err = esp_vfs_fat_sdmmc_mount(MOUNT, &host, &slot, &mount, &card);
    if (err != ESP_OK) {
        card = NULL;
        ESP_LOGW(TAG, "no SD card mounted (%s): no music", esp_err_to_name(err));
        return;
    }
    uint64_t total = 0, free_bytes = 0;
    esp_vfs_fat_info(MOUNT, &total, &free_bytes);
    ESP_LOGI(TAG, "card \"%s\", %u MB, %u MB free, at %d kHz on CLK %d CMD %d D0 %d D1 %d D2 %d D3 %d",
             card->cid.name, (unsigned)(total >> 20), (unsigned)(free_bytes >> 20), card->real_freq_khz,
             PIN_SD_CLK, PIN_SD_CMD, PIN_SD_D0, PIN_SD_D1, PIN_SD_D2, PIN_SD_D3);
    mkdir(ROOT, 0775);

    ring = heap_caps_malloc(RING * sizeof(int16_t), MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
    if (!ring) { ESP_LOGW(TAG, "no memory for the music's ring: no music"); return; }
    xTaskCreatePinnedToCore(music_reader, "music", 6144, NULL, 4, &music_task, 0);
    snd_stream_set(&STREAM);
}

int hal_sd_ready(void) { return card != NULL; }

#else
void hal_sd_init(void) {}
int hal_sd_ready(void) { return 0; }
void hal_sd_command(const char *line) { (void)line; }
#endif
