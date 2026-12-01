/* The Bluetooth LE keyboard host. See hal_kbd.h for what it is for.

   Everything here runs on the NimBLE host task except the four small
   functions the console loop calls, which only read and clear words.

   The life of a link: scan, connect, encrypt (pairing the first time, the
   stored key after), find the HID service, read its report map, find each
   input report's client configuration and report reference descriptors,
   subscribe, then turn notifications into buttons. Any failure on the way
   drops the link and the scan starts again. */
#include "sdkconfig.h"
#if CONFIG_HOCUS_BLE_KEYBOARD
#include <stdio.h>
#include <string.h>
#include <ctype.h>
#include "esp_log.h"
#include "esp_random.h"
#include "nimble/nimble_port.h"
#include "nimble/nimble_port_freertos.h"
#include "host/ble_hs.h"
#include "host/util/util.h"
#include "console.h"
#include "hid_map.h"
#include "hal_kbd.h"

static const char *TAG = "kbd";

void ble_store_config_init(void);

#define UUID_HID        0x1812
#define UUID_REPORT     0x2A4D
#define UUID_REPORT_MAP 0x2A4B
#define UUID_CCCD       0x2902
#define UUID_REPORT_REF 0x2908
#define MAX_REPORTS     8
#define MAX_CHRS        24
#define MAP_MAX         768
#define MIN_RSSI        (-80)        /* a keyboard on the desk, not the neighbour's */

/* The keys past the ten buttons, in the same word, clear of BTN_COUNT
   (the same bits the serial pad's line uses). */
#define BIT_HOME (1u << 12)
#define BIT_MUTE (1u << 13)
#define BIT_SHOT (1u << 14)

typedef struct { uint16_t val, end, cccd, ref; uint8_t id, input, notify; uint16_t mask; } report_t;

static uint8_t own_addr_type;
static uint16_t conn = BLE_HS_CONN_HANDLE_NONE;
static int ready, connecting;
static uint16_t svc_start, svc_end, map_handle;
static uint16_t chr_def[MAX_CHRS];
static int nchr;
static report_t rep[MAX_REPORTS];
static int nrep;
static uint8_t map_buf[MAP_MAX];
static int map_len;
static hid_map_t hmap;
static ble_addr_t rejected[4];
static int nrejected;
static char peer_name[20];

static volatile uint16_t held, latched;      /* buttons plus BIT_HOME and BIT_MUTE */
static volatile uint8_t home_ev, mute_ev, shot_ev;
static char note[48] = "KEYBOARD: BLUETOOTH STARTING";

static void scan_start(void);
static int gap_event(struct ble_gap_event *event, void *arg);

static void set_note(const char *fmt, const char *a)
{
    char buf[sizeof note];
    snprintf(buf, sizeof buf, fmt, a);
    for (char *p = buf; *p; p++) *p = (char)toupper((unsigned char)*p);
    memcpy(note, buf, sizeof note);
    ESP_LOGI(TAG, "%s", note);
}

/* ===== KEYS ===== */
static void on_key(int usage, void *arg)
{
    uint16_t *m = arg;
    switch (usage) {
    case 0x52: case 0x1A: *m |= BTN_BIT(BTN_UP); break;        /* up, W */
    case 0x51: case 0x16: *m |= BTN_BIT(BTN_DOWN); break;      /* down, S */
    case 0x50: case 0x04: *m |= BTN_BIT(BTN_LEFT); break;      /* left, A */
    case 0x4F: case 0x07: *m |= BTN_BIT(BTN_RIGHT); break;     /* right, D */
    case 0x1D: case 0x0D: *m |= BTN_BIT(BTN_A); break;         /* Z, J */
    case 0x1B: case 0x0E: *m |= BTN_BIT(BTN_B); break;         /* X, K */
    case 0x06: case 0x0F: *m |= BTN_BIT(BTN_C); break;         /* C, L */
    case 0x19: case 0x33: *m |= BTN_BIT(BTN_D); break;         /* V, semicolon */
    case 0x28: case 0x2C: case 0x58: *m |= BTN_BIT(BTN_START); break;   /* Enter, Space, keypad Enter */
    case 0x2A: case 0x2B: *m |= BTN_BIT(BTN_SELECT); break;    /* Backspace, Tab */
    case 0x29: *m |= BIT_HOME; break;                          /* Esc */
    case 0x10: *m |= BIT_MUTE; break;                          /* M */
    case 0x45: *m |= BIT_SHOT; break;                          /* F12 */
    default: break;
    }
}

static void on_report(report_t *r, const uint8_t *data, int len)
{
    uint16_t before = 0, after = 0, m = 0;
    for (int i = 0; i < nrep; i++) before |= rep[i].mask;
    hid_map_keys(&hmap, r->id, data, len, on_key, &m);
    r->mask = m;
    for (int i = 0; i < nrep; i++) after |= rep[i].mask;
    uint16_t down = after & (uint16_t)~before;
    held = after;
    latched |= down;
    if (down & BIT_HOME) home_ev = 1;
    if (down & BIT_MUTE) mute_ev = 1;
    if (down & BIT_SHOT) shot_ev = 1;
}

/* ===== THE LINK COMING UP ===== */
static void drop(const char *why)
{
    ESP_LOGW(TAG, "dropping the link: %s", why);
    if (conn != BLE_HS_CONN_HANDLE_NONE) ble_gap_terminate(conn, BLE_ERR_REM_USER_CONN_TERM);
}

static void reject_peer(void)
{
    struct ble_gap_conn_desc d;
    if (conn != BLE_HS_CONN_HANDLE_NONE && ble_gap_conn_find(conn, &d) == 0) {
        rejected[nrejected++ & 3] = d.peer_id_addr;
        rejected[nrejected++ & 3] = d.peer_ota_addr;
    }
}

static void subscribe_next(int i);

static int on_cccd(uint16_t ch, const struct ble_gatt_error *err, struct ble_gatt_attr *attr, void *arg)
{
    int i = (int)(intptr_t)arg;
    if (err->status != 0) ESP_LOGW(TAG, "report %d: subscribing failed, status %d", i, err->status);
    subscribe_next(i + 1);
    return 0;
}

static void subscribe(int i)
{
    static const uint8_t on[2] = { 1, 0 };
    report_t *r = &rep[i];
    if (!r->cccd || !r->input) { subscribe_next(i + 1); return; }
    if (ble_gattc_write_flat(conn, r->cccd, on, sizeof on, on_cccd, (void *)(intptr_t)i) != 0) subscribe_next(i + 1);
}

static int on_ref(uint16_t ch, const struct ble_gatt_error *err, struct ble_gatt_attr *attr, void *arg)
{
    int i = (int)(intptr_t)arg;
    uint8_t v[2] = { 0, 1 };
    if (err->status == 0 && attr && attr->om) os_mbuf_copydata(attr->om, 0, OS_MBUF_PKTLEN(attr->om) < 2 ? OS_MBUF_PKTLEN(attr->om) : 2, v);
    rep[i].id = v[0];
    rep[i].input = v[1] == 1;
    subscribe(i);
    return 0;
}

static int on_dsc(uint16_t ch, const struct ble_gatt_error *err, uint16_t chr_val, const struct ble_gatt_dsc *dsc, void *arg)
{
    int i = (int)(intptr_t)arg;
    if (err->status == 0 && dsc) {
        uint16_t u = ble_uuid_u16(&dsc->uuid.u);
        if (u == UUID_CCCD) rep[i].cccd = dsc->handle;
        else if (u == UUID_REPORT_REF) rep[i].ref = dsc->handle;
        return 0;
    }
    /* The list is done (or could not be read): the report reference says
       which report this is, then the subscription. */
    if (rep[i].ref && ble_gattc_read(conn, rep[i].ref, on_ref, (void *)(intptr_t)i) == 0) return 0;
    rep[i].input = 1;
    subscribe(i);
    return 0;
}

static void subscribe_next(int i)
{
    for (; i < nrep; i++) {
        if (!rep[i].notify || rep[i].end <= rep[i].val) continue;
        if (ble_gattc_disc_all_dscs(conn, rep[i].val, rep[i].end, on_dsc, (void *)(intptr_t)i) == 0) return;
    }
    int n = 0;
    for (int k = 0; k < nrep; k++) if (rep[k].cccd && rep[k].input) n++;
    if (!n) { reject_peer(); drop("no input report to subscribe to"); return; }
    ready = 1;
    set_note("KEYBOARD: %s", peer_name[0] ? peer_name : "CONNECTED");
    ESP_LOGI(TAG, "ready: %d input report(s), %d keyboard field(s) in a %d byte report map", n, hmap.n, map_len);
}

static int on_map(uint16_t ch, const struct ble_gatt_error *err, struct ble_gatt_attr *attr, void *arg)
{
    if (err->status == 0 && attr && attr->om) {
        int n = OS_MBUF_PKTLEN(attr->om);
        if (map_len + n > MAP_MAX) n = MAP_MAX - map_len;
        if (n > 0) { os_mbuf_copydata(attr->om, 0, n, map_buf + map_len); map_len += n; }
        return 0;
    }
    if (err->status != BLE_HS_EDONE && map_len == 0) { drop("the report map could not be read"); return 0; }
    if (hid_map_parse(&hmap, map_buf, map_len) == 0) {
        reject_peer();
        drop("its report map has no keys: not a keyboard");
        return 0;
    }
    subscribe_next(0);
    return 0;
}

static int on_chr(uint16_t ch, const struct ble_gatt_error *err, const struct ble_gatt_chr *chr, void *arg)
{
    if (err->status == 0 && chr) {
        uint16_t u = ble_uuid_u16(&chr->uuid.u);
        if (nchr < MAX_CHRS) chr_def[nchr++] = chr->def_handle;
        if (u == UUID_REPORT_MAP) map_handle = chr->val_handle;
        else if (u == UUID_REPORT && nrep < MAX_REPORTS) {
            report_t *r = &rep[nrep++];
            memset(r, 0, sizeof *r);
            r->val = chr->val_handle;
            r->end = chr->def_handle;       /* fixed up below, once the next characteristic is known */
            r->notify = (chr->properties & BLE_GATT_CHR_PROP_NOTIFY) != 0;
        }
        return 0;
    }
    if (!map_handle || !nrep) { reject_peer(); drop("no report map or no reports in its HID service"); return 0; }
    /* A characteristic's descriptors run to the handle before the next
       characteristic's declaration, or to the end of the service. */
    for (int i = 0; i < nrep; i++) {
        uint16_t end = svc_end;
        for (int k = 0; k < nchr; k++) if (chr_def[k] > rep[i].val && chr_def[k] - 1 < end) end = chr_def[k] - 1;
        rep[i].end = end;
    }
    map_len = 0;
    if (ble_gattc_read_long(conn, map_handle, 0, on_map, NULL) != 0) drop("could not start reading the report map");
    return 0;
}

static int on_svc(uint16_t ch, const struct ble_gatt_error *err, const struct ble_gatt_svc *svc, void *arg)
{
    if (err->status == 0 && svc) {
        if (!svc_start) { svc_start = svc->start_handle; svc_end = svc->end_handle; }
        return 0;
    }
    if (!svc_start) { reject_peer(); drop("no HID service"); return 0; }
    if (ble_gattc_disc_all_chrs(conn, svc_start, svc_end, on_chr, NULL) != 0) drop("could not list the HID service");
    return 0;
}

static void discover(void)
{
    static const ble_uuid16_t hid = BLE_UUID16_INIT(UUID_HID);
    svc_start = svc_end = map_handle = 0;
    nchr = nrep = map_len = 0;
    memset(&hmap, 0, sizeof hmap);
    if (ble_gattc_disc_svc_by_uuid(conn, &hid.u, on_svc, NULL) != 0) drop("could not look for the HID service");
}

/* ===== SCANNING ===== */
static int is_bonded(const ble_addr_t *a)
{
    ble_addr_t peers[8];
    int n = 0;
    if (ble_store_util_bonded_peers(peers, &n, 8) != 0) return 0;
    for (int i = 0; i < n; i++) if (ble_addr_cmp(&peers[i], a) == 0) return 1;
    return 0;
}

static int bonds(void)
{
    ble_addr_t peers[8];
    int n = 0;
    return ble_store_util_bonded_peers(peers, &n, 8) == 0 ? n : 0;
}

/* What the scan has learned about each advertiser. A keyboard may say it
   is one in its advertisement or only in its scan response, and its name
   usually comes in the second, so the two are gathered per address before
   anything is decided. */
#define SEEN 32
typedef struct {
    ble_addr_t addr;
    char name[20];
    int8_t rssi;
    uint8_t connectable, directed, hid, keyboard, discoverable, logged, heard;
    uint16_t appearance;
    uint8_t types, raw_len, raw[31];      /* which kinds of report it sent, and its last advertisement, for the log */
} seen_t;
static seen_t seen[SEEN];
static int nseen;
static uint32_t adv_count;

static seen_t *seen_get(const ble_addr_t *a)
{
    for (int i = 0; i < SEEN && i < nseen; i++) if (ble_addr_cmp(&seen[i].addr, a) == 0) return &seen[i];
    seen_t *e = &seen[nseen++ % SEEN];
    memset(e, 0, sizeof *e);
    e->addr = *a;
    return e;
}

static void connect_to(const seen_t *e)
{
    snprintf(peer_name, sizeof peer_name, "%s", e->name);
    ESP_LOGI(TAG, "connecting to %02x:%02x:%02x:%02x:%02x:%02x \"%s\"",
             e->addr.val[5], e->addr.val[4], e->addr.val[3], e->addr.val[2], e->addr.val[1], e->addr.val[0], peer_name);
    ble_gap_disc_cancel();
    /* 7.5 to 15 ms between connection events: a key reaches the game within a tick. */
    struct ble_gap_conn_params cp = {
        .scan_itvl = 0x0010, .scan_window = 0x0010, .itvl_min = 6, .itvl_max = 12,
        .latency = 0, .supervision_timeout = 300, .min_ce_len = 0, .max_ce_len = 0,
    };
    int rc = ble_gap_connect(own_addr_type, &e->addr, 10000, &cp, gap_event, NULL);
    if (rc != 0) { ESP_LOGW(TAG, "connect failed to start: %d", rc); scan_start(); return; }
    connecting = 1;
    set_note("KEYBOARD: CONNECTING %s", peer_name);
}

static void on_adv(const struct ble_gap_disc_desc *d)
{
    struct ble_hs_adv_fields f;
    if (connecting || conn != BLE_HS_CONN_HANDLE_NONE) return;
    seen_t *e = seen_get(&d->addr);
    e->rssi = d->rssi;
    adv_count++;
    e->types |= (uint8_t)(1u << (d->event_type & 7));
    if (d->event_type != BLE_HCI_ADV_RPT_EVTYPE_SCAN_RSP && d->length_data <= sizeof e->raw) {
        memcpy(e->raw, d->data, d->length_data);
        e->raw_len = d->length_data;
    }
    if (d->event_type == BLE_HCI_ADV_RPT_EVTYPE_DIR_IND) {
        e->directed = e->connectable = 1;         /* a bonded keyboard calling this console by its address */
    } else {
        if (d->event_type == BLE_HCI_ADV_RPT_EVTYPE_ADV_IND) e->connectable = 1;
        if (ble_hs_adv_parse_fields(&f, d->data, d->length_data) != 0) return;
        if (f.name && f.name_len && !e->name[0]) {
            int n = f.name_len < 19 ? f.name_len : 19;
            memcpy(e->name, f.name, n);
            e->name[n] = 0;
        }
        for (int i = 0; i < f.num_uuids16; i++) if (ble_uuid_u16(&f.uuids16[i].u) == UUID_HID) e->hid = 1;
        /* Appearance 0x03C0 is a generic HID device, 0x03C1 a keyboard, 0x03C4 a gamepad. */
        if (f.appearance_is_present) {
            e->appearance = f.appearance;
            if (f.appearance == 0x03C1 || f.appearance == 0x03C0 || f.appearance == 0x03C4) e->keyboard = 1;
        }
        if (d->event_type == BLE_HCI_ADV_RPT_EVTYPE_ADV_IND)
            e->discoverable = (f.flags & (BLE_HS_ADV_F_DISC_LTD | BLE_HS_ADV_F_DISC_GEN)) != 0;
    }

    /* One this console has bonded with is taken as it comes. A stranger
       must say it is a HID device, be asking to be found, and be near. */
    const char *why = NULL;
    int bonded = is_bonded(&e->addr);
    if (!e->connectable) why = "not connectable";
    else if (!e->directed && !e->hid && !e->keyboard) why = "not a HID device";
    else if (!e->directed && !bonded && !e->discoverable) why = "not in pairing mode";
    else if (!e->directed && !bonded && e->rssi < MIN_RSSI) why = "too far away";
    else {
        for (int i = 0; i < 4; i++) if (ble_addr_cmp(&rejected[i], &e->addr) == 0) why = "not a keyboard, tried before";
        /* The name usually comes in the scan response, a moment after the
           advertisement that qualified it: wait for it, but not for long. */
        if (!why && !e->directed && !e->name[0] && ++e->heard < 4) return;
        if (!why) { connect_to(e); return; }
    }
    /* One line per device per thing learned, so the log says what is in
       the room without filling up. */
    uint8_t stamp = (uint8_t)(1 | (e->name[0] ? 2 : 0) | (e->hid || e->keyboard ? 4 : 0) | (e->discoverable ? 8 : 0));
    if ((e->name[0] || e->hid || e->keyboard) && e->logged != stamp) {
        e->logged = stamp;
        ESP_LOGI(TAG, "seen %02x:%02x:%02x:%02x:%02x:%02x \"%s\" rssi %d%s%s appearance %04x: %s",
                 e->addr.val[5], e->addr.val[4], e->addr.val[3], e->addr.val[2], e->addr.val[1], e->addr.val[0],
                 e->name, e->rssi, e->hid ? " HID" : "", e->discoverable ? " discoverable" : "", e->appearance, why);
    }
}

static void scan_start(void)
{
    struct ble_gap_disc_params p = { .itvl = 0x0060, .window = 0x0030, .passive = 0, .filter_duplicates = 0 };
    int rc = ble_gap_disc(own_addr_type, BLE_HS_FOREVER, &p, gap_event, NULL);
    if (rc != 0 && rc != BLE_HS_EALREADY) { ESP_LOGW(TAG, "scan failed to start: %d", rc); return; }
    set_note(bonds() ? "KEYBOARD: PRESS A KEY TO CONNECT%s" : "KEYBOARD: PUT ONE IN PAIRING MODE%s", "");
}

/* ===== GAP ===== */
static int gap_event(struct ble_gap_event *event, void *arg)
{
    struct ble_gap_conn_desc d;
    switch (event->type) {
    case BLE_GAP_EVENT_DISC:
        on_adv(&event->disc);
        return 0;
    case BLE_GAP_EVENT_DISC_COMPLETE:
        if (!connecting && conn == BLE_HS_CONN_HANDLE_NONE) scan_start();
        return 0;
    case BLE_GAP_EVENT_CONNECT:
        connecting = 0;
        if (event->connect.status != 0) {
            ESP_LOGW(TAG, "connection failed: %d", event->connect.status);
            scan_start();
            return 0;
        }
        conn = event->connect.conn_handle;
        ready = 0;
        set_note("KEYBOARD: PAIRING %s", peer_name);
        /* HID reports are only readable on an encrypted link. This pairs
           the first time and uses the stored key after. */
        if (ble_gap_security_initiate(conn) != 0) ESP_LOGW(TAG, "security did not start");
        return 0;
    case BLE_GAP_EVENT_ENC_CHANGE:
        if (event->enc_change.status == 0) {
            ESP_LOGI(TAG, "link encrypted");
            discover();
        } else {
            /* A stored key the keyboard no longer has: forget it, so the
               next connection pairs afresh. */
            ESP_LOGW(TAG, "encryption failed: %d", event->enc_change.status);
            if (ble_gap_conn_find(event->enc_change.conn_handle, &d) == 0) ble_store_util_delete_peer(&d.peer_id_addr);
            drop("encryption failed");
        }
        return 0;
    case BLE_GAP_EVENT_REPEAT_PAIRING:
        /* The keyboard has forgotten this console and pairs again. */
        if (ble_gap_conn_find(event->repeat_pairing.conn_handle, &d) == 0) ble_store_util_delete_peer(&d.peer_id_addr);
        return BLE_GAP_REPEAT_PAIRING_RETRY;
    case BLE_GAP_EVENT_PASSKEY_ACTION: {
        struct ble_sm_io io = { .action = event->passkey.params.action };
        if (io.action == BLE_SM_IOACT_DISP) {
            char digits[8];
            io.passkey = esp_random() % 1000000u;
            snprintf(digits, sizeof digits, "%06u", (unsigned)io.passkey);
            set_note("KEYBOARD: TYPE %s THEN ENTER", digits);
            ble_sm_inject_io(event->passkey.conn_handle, &io);
        } else if (io.action == BLE_SM_IOACT_NUMCMP) {
            io.numcmp_accept = 1;
            ble_sm_inject_io(event->passkey.conn_handle, &io);
        }
        return 0;
    }
    case BLE_GAP_EVENT_NOTIFY_RX: {
        uint8_t data[40];
        int n = OS_MBUF_PKTLEN(event->notify_rx.om);
        if (n > (int)sizeof data) n = sizeof data;
        os_mbuf_copydata(event->notify_rx.om, 0, n, data);
        for (int i = 0; i < nrep; i++)
            if (rep[i].val == event->notify_rx.attr_handle) { on_report(&rep[i], data, n); break; }
        return 0;
    }
    case BLE_GAP_EVENT_DISCONNECT:
        ESP_LOGI(TAG, "disconnected, reason %d", event->disconnect.reason);
        conn = BLE_HS_CONN_HANDLE_NONE;
        ready = 0;
        held = 0;
        for (int i = 0; i < MAX_REPORTS; i++) rep[i].mask = 0;
        scan_start();
        return 0;
    case BLE_GAP_EVENT_CONN_UPDATE_REQ:
        return 0;                                /* whatever the keyboard asks for */
    default:
        return 0;
    }
}

static void on_sync(void)
{
    ble_hs_util_ensure_addr(0);
    if (ble_hs_id_infer_auto(0, &own_addr_type) != 0) { ESP_LOGE(TAG, "no Bluetooth address"); return; }
    ESP_LOGI(TAG, "Bluetooth LE up, %d bonded keyboard(s)", bonds());
    scan_start();
}

static void on_reset(int reason)
{
    ESP_LOGW(TAG, "host reset, reason %d", reason);
    conn = BLE_HS_CONN_HANDLE_NONE;
    ready = connecting = 0;
    held = 0;
}

static void host_task(void *arg)
{
    nimble_port_run();
    nimble_port_freertos_deinit();
}

void hal_kbd_init(void)
{
    esp_err_t err = nimble_port_init();
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "Bluetooth did not start: %s", esp_err_to_name(err));
        set_note("KEYBOARD: NO BLUETOOTH%s", "");
        return;
    }
    ble_hs_cfg.sync_cb = on_sync;
    ble_hs_cfg.reset_cb = on_reset;
    ble_hs_cfg.store_status_cb = ble_store_util_status_rr;
    /* The console can show six digits, so a keyboard that insists on a
       passkey gets one to type; one that does not pairs without. */
    ble_hs_cfg.sm_io_cap = BLE_HS_IO_DISPLAY_ONLY;
    ble_hs_cfg.sm_bonding = 1;
    ble_hs_cfg.sm_mitm = 0;
    ble_hs_cfg.sm_sc = 1;
    ble_hs_cfg.sm_our_key_dist = BLE_SM_PAIR_KEY_DIST_ENC | BLE_SM_PAIR_KEY_DIST_ID;
    ble_hs_cfg.sm_their_key_dist = BLE_SM_PAIR_KEY_DIST_ENC | BLE_SM_PAIR_KEY_DIST_ID;
    ble_store_config_init();
    nimble_port_freertos_init(host_task);
}

uint16_t hal_kbd_buttons(void)
{
    uint16_t m = held | latched;
    latched = 0;
    return m & ((1u << BTN_COUNT) - 1);
}

int hal_kbd_take_home(void) { int e = home_ev; home_ev = 0; return e; }
int hal_kbd_take_mute(void) { int e = mute_ev; mute_ev = 0; return e; }
int hal_kbd_take_shot(void) { int e = shot_ev; shot_ev = 0; return e; }
const char *hal_kbd_note(void) { return note; }
int hal_kbd_connected(void) { return ready; }

void hal_kbd_report(void)
{
    if (ready || conn != BLE_HS_CONN_HANDLE_NONE) return;
    int named = 0, hid = 0, n = nseen < SEEN ? nseen : SEEN;
    for (int i = 0; i < n; i++) { if (seen[i].name[0]) named++; if (seen[i].hid || seen[i].keyboard) hid++; }
    ESP_LOGI(TAG, "scanning: %u advertisements from %d device(s) so far, %d with a name, %d saying HID",
             (unsigned)adv_count, nseen, named, hid);
    /* While nothing has been found, what is in the room, in full: the
       address, its type, the kinds of report (bit 0 connectable, 1 directed,
       2 scannable, 3 not connectable, 4 scan response) and the bytes. */
    for (int i = 0; i < n && !hid; i++) {
        char hex[2 * 31 + 1];
        for (int k = 0; k < seen[i].raw_len; k++) snprintf(hex + 2 * k, 3, "%02x", seen[i].raw[k]);
        hex[2 * seen[i].raw_len] = 0;
        ESP_LOGI(TAG, "  %02x:%02x:%02x:%02x:%02x:%02x type %d rssi %d reports %02x \"%s\" %s",
                 seen[i].addr.val[5], seen[i].addr.val[4], seen[i].addr.val[3], seen[i].addr.val[2], seen[i].addr.val[1],
                 seen[i].addr.val[0], seen[i].addr.type, seen[i].rssi, seen[i].types, seen[i].name, hex);
    }
}

void hal_kbd_forget(void)
{
    ble_store_clear();
    if (conn != BLE_HS_CONN_HANDLE_NONE) ble_gap_terminate(conn, BLE_ERR_REM_USER_CONN_TERM);
    ESP_LOGI(TAG, "every bonded keyboard forgotten");
}

#endif
