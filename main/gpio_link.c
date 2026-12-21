/*
 * gpio_link.c — Giao thức truyền 2 dây bằng GPIO (bit-bang), có thích nghi tốc độ
 *
 * ==================== TÓM TẮT THIẾT KẾ ====================
 *
 * Dây CLK (Tx -> Rx): Tx ĐẢO MỨC CLK SAU MỖI BIT (cả cạnh lên lẫn cạnh xuống đều là 1 bit).
 * Dây DAT (2 chiều) : Tx đặt bit lên DAT TRƯỚC khi đảo CLK (setup = nửa chu kỳ bit).
 *                     Rx thấy CLK đổi mức -> đọc DAT trong CÙNG lần đọc thanh ghi GPIO_IN.
 *   => Rx tự đi theo đồng hồ của Tx, không cần biết trước tốc độ.
 *   => Thích nghi chỉ cần đổi tốc độ ở phía Tx.
 *
 * Một giao dịch (transaction):
 *
 *   CLK: _|‾  (lặng T_WAKE)  ‾|_|‾|_|‾ ... ‾|_   (lặng T_IDLE)   _|‾|_|‾ ...(17 cạnh)
 *        ^cạnh đánh thức     preamble SYNC hdr payload CRC       pha trả lời
 *   DAT:  do Tx lái ............................................. do Rx lái (ACK 16 bit)
 *
 *   Khung: [AA AA][SYNC 4B][type 1B][seq 1B][len 2B][payload len B][CRC32 4B]
 *   Trả lời: start bit '1' + 16 bit = (mã << 8) | seq, Tx cấp xung CLK để đọc.
 *
 * Chống tranh chấp đường DAT (cả 2 cùng lái):
 *   - Tx nhả DAT ngay sau bit cuối; Rx chỉ lái khi CLK đã lặng >= T_IDLE.
 *   - Rx nhả DAT ngay sau cạnh thứ 17; Tx chỉ lái lại sau T_GUARD.
 *   - Tx không nhận được trả lời -> chờ T_HOLDOFF (> T_RESP_EDGE) rồi mới lái lại.
 *
 * Độ tin cậy: CRC32 + Stop-and-Wait ARQ với số thứ tự (seq) => đúng nội dung,
 * không mất, không trùng, đúng thứ tự.
 *
 * Thích nghi: huấn luyện (training) khi khởi động / sau khi phục hồi + ARF lúc chạy.
 */
#include <string.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/stream_buffer.h"
#include "driver/gpio.h"
#include "esp_attr.h"
#include "esp_cpu.h"
#include "esp_log.h"
#include "esp_rom_crc.h"
#include "esp_rom_sys.h"
#include "soc/gpio_reg.h"
#include "soc/gpio_struct.h"
#include "hal/gpio_ll.h"
#include "link_config.h"
#include "gpio_link.h"

static const char *TAG = "link";

/* ---------- Thời gian quy đổi ra chu kỳ CPU ---------- */
#define CPU_MHZ         CONFIG_ESP_DEFAULT_CPU_FREQ_MHZ
#define US2CYC(us)      ((uint32_t)(us) * CPU_MHZ)
#define NS2CYC(ns)      ((uint32_t)(ns) * CPU_MHZ / 1000u)

#define TX_CLK_M        (1u << PIN_TX_CLK)
#define TX_DAT_M        (1u << PIN_TX_DAT)
#define RX_CLK_M        (1u << PIN_RX_CLK)
#define RX_DAT_M        (1u << PIN_RX_DAT)

/* ---------- Loại khung và mã trả lời ---------- */
#define FT_DATA         0xD1    /* dữ liệu ứng dụng */
#define FT_TRAIN        0x7A    /* huấn luyện, Rx chỉ kiểm CRC, không giao lên ứng dụng */
#define FT_PING         0x91    /* thăm dò khi mất kết nối */

#define R_ACK           0xA5    /* nhận đúng */
#define R_ACK_PAUSE     0xA6    /* nhận đúng, bộ đệm Rx sắp đầy: tạm dừng */
#define R_BUSY          0x3C    /* bộ đệm Rx đầy: chưa nhận, gửi lại sau */
#define R_NACK          0x5A    /* khung hỏng (CRC sai, cụt, thừa bit) */

/* Kết quả 1 lần gửi, nhìn từ Tx */
typedef enum { RES_ACK, RES_PAUSE, RES_BUSY, RES_NACK, RES_NORESP, RES_BADRESP } tx_res_t;

/* ---------- Bảng tốc độ (kbps). Tx chọn 1 mức; Rx không cần biết. ---------- */
static const uint32_t s_rates_kbps[] = {
    250, 500, 1000, 1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000, 6000, 7000, 8000,
};
#define N_RATES ((int)(sizeof(s_rates_kbps) / sizeof(s_rates_kbps[0])))

/* ---------- Trạng thái dùng chung ---------- */
static StreamBufferHandle_t s_tx_stream, s_rx_stream;
static TaskHandle_t         s_rx_task;
static portMUX_TYPE         s_tx_mux = portMUX_INITIALIZER_UNLOCKED;
static portMUX_TYPE         s_rx_mux = portMUX_INITIALIZER_UNLOCKED;
static volatile link_stats_t s_st;

/* Bộ đệm khung: preamble(2) + sync(4) + hdr(4) + payload + crc(4) */
#define FRAME_OVERHEAD  14
#define HDR_OFFSET      6
#define PAYLOAD_OFFSET  10
static uint8_t s_txbuf[LINK_MAX_PAYLOAD + FRAME_OVERHEAD];
static uint8_t s_rxbuf[LINK_MAX_PAYLOAD + 8];           /* hdr(4) + payload + crc(4) */

static uint32_t s_tx_clk;   /* mức CLK hiện tại phía Tx */
static uint32_t s_rx_last;  /* giá trị GPIO_IN lần cuối thấy cạnh, phía Rx */

static inline __attribute__((always_inline)) uint32_t cc(void)
{
    return esp_cpu_get_cycle_count();
}

static inline __attribute__((always_inline)) void busy_wait(uint32_t cyc)
{
    uint32_t t = cc();
    while (cc() - t < cyc) { }
}

/* =========================================================================
 *                               PHÍA TX
 * ========================================================================= */

static inline __attribute__((always_inline)) void tx_clk_toggle(void)
{
    s_tx_clk ^= 1u;
    REG_WRITE(s_tx_clk ? GPIO_OUT_W1TS_REG : GPIO_OUT_W1TC_REG, TX_CLK_M);
}

/*
 * Phát n byte, MSB trước. Mỗi bit: đặt DAT -> chờ setup -> đảo CLK -> chờ hết chu kỳ.
 * Lịch tuyệt đối (t += period) để sai số không cộng dồn.
 * Trả về số chu kỳ CPU thực tế đã dùng (để đo bitrate thực).
 */
static IRAM_ATTR uint32_t tx_burst(const uint8_t *p, int n, uint32_t period, uint32_t setup)
{
    uint32_t clk = s_tx_clk;
    uint32_t t = cc();
    const uint32_t start = t;

    for (int i = 0; i < n; i++) {
        const uint32_t b = p[i];
        for (int k = 7; k >= 0; k--) {
            REG_WRITE(((b >> k) & 1u) ? GPIO_OUT_W1TS_REG : GPIO_OUT_W1TC_REG, TX_DAT_M);
            while (cc() - t < setup) { }
            clk ^= 1u;
            REG_WRITE(clk ? GPIO_OUT_W1TS_REG : GPIO_OUT_W1TC_REG, TX_CLK_M);
            t += period;
            while ((int32_t)(cc() - t) < 0) { }
        }
    }
    s_tx_clk = clk;
    return cc() - start;
}

/*
 * Một giao dịch hoàn chỉnh: đánh thức -> phát khung -> đổi chiều DAT -> đọc trả lời.
 * Chạy trong vùng găng (ngắt core 0 bị tắt) để thời gian chính xác.
 * Trả về true nếu đọc được 16 bit trả lời (chưa kiểm tra nội dung).
 */
static IRAM_ATTR bool tx_transaction(const uint8_t *frame, int n, uint32_t period,
                                     uint16_t *resp, uint32_t *burst_cyc)
{
    /* Tx giành quyền lái DAT */
    REG_WRITE(GPIO_OUT_W1TC_REG, TX_DAT_M);
    REG_WRITE(GPIO_ENABLE_W1TS_REG, TX_DAT_M);

    /* Cạnh đánh thức: sinh ngắt GPIO bên Rx, rồi chờ Rx kịp thức dậy */
    tx_clk_toggle();
    busy_wait(US2CYC(T_WAKE_US));

    *burst_cyc = tx_burst(frame, n, period, period / 2);

    /* Nhả DAT (kéo về 0 rồi tắt output), từ đây Rx được phép lái */
    REG_WRITE(GPIO_OUT_W1TC_REG, TX_DAT_M);
    REG_WRITE(GPIO_ENABLE_W1TC_REG, TX_DAT_M);

    /* Chờ start bit '1' từ Rx; yêu cầu thấy '1' 3 lần liên tiếp để chống nhiễu */
    const uint32_t t0 = cc();
    int ones = 0;
    while (ones < 3) {
        ones = (REG_READ(GPIO_IN_REG) & TX_DAT_M) ? ones + 1 : 0;
        if (cc() - t0 > US2CYC(T_RESP_WAIT_US)) {
            busy_wait(US2CYC(T_HOLDOFF_US));
            return false;
        }
    }

    /* Cấp 16 cạnh CLK, mỗi cạnh Rx đặt 1 bit; Tx đọc sau T_RESP_BIT */
    uint32_t r = 0;
    for (int i = 0; i < 16; i++) {
        tx_clk_toggle();
        busy_wait(NS2CYC(T_RESP_BIT_NS));
        r = (r << 1) | ((REG_READ(GPIO_IN_REG) >> PIN_TX_DAT) & 1u);
    }
    tx_clk_toggle();                    /* cạnh 17: báo Rx nhả DAT */
    busy_wait(US2CYC(T_GUARD_US));

    *resp = (uint16_t)r;
    return true;
}

static void put_be32(uint8_t *p, uint32_t v)
{
    p[0] = v >> 24; p[1] = v >> 16; p[2] = v >> 8; p[3] = v;
}

/* Đóng khung (payload đã nằm sẵn ở s_txbuf + PAYLOAD_OFFSET) và gửi 1 lần */
static tx_res_t send_frame(uint8_t type, uint8_t seq, int len, int rate_idx)
{
    uint8_t *f = s_txbuf;
    f[0] = 0xAA; f[1] = 0xAA;
    put_be32(&f[2], SYNC_WORD);
    f[6] = type; f[7] = seq; f[8] = (uint8_t)(len >> 8); f[9] = (uint8_t)len;
    put_be32(&f[PAYLOAD_OFFSET + len], esp_rom_crc32_le(0, &f[HDR_OFFSET], 4 + len));

    const int nbytes = FRAME_OVERHEAD + len;
    const uint32_t period = (uint32_t)CPU_MHZ * 1000u / s_rates_kbps[rate_idx];
    uint16_t resp = 0;
    uint32_t cyc = 1;

    portENTER_CRITICAL(&s_tx_mux);
    bool got = tx_transaction(f, nbytes, period, &resp, &cyc);
    portEXIT_CRITICAL(&s_tx_mux);

    s_st.actual_kbps = (uint32_t)((uint64_t)nbytes * 8u * CPU_MHZ * 1000u / cyc);

    if (!got) {
        return RES_NORESP;
    }
    const uint8_t code = resp >> 8, rseq = resp & 0xFF;
    if (code == R_NACK) {
        return RES_NACK;
    }
    if (rseq != seq) {
        esp_rom_delay_us(T_HOLDOFF_US);
        return RES_BADRESP;
    }
    switch (code) {
    case R_ACK:       return RES_ACK;
    case R_ACK_PAUSE: return RES_PAUSE;
    case R_BUSY:      return RES_BUSY;
    default:
        esp_rom_delay_us(T_HOLDOFF_US);
        return RES_BADRESP;
    }
}

/* Đổi độ mạnh dòng ra của 2 chân Tx (0 ~5 mA ... 3 ~40 mA) */
static void set_drive(int d)
{
    gpio_set_drive_capability(PIN_TX_CLK, (gpio_drive_cap_t)d);
    gpio_set_drive_capability(PIN_TX_DAT, (gpio_drive_cap_t)d);
    s_st.drive = d;
}

/* Sinh dữ liệu giả ngẫu nhiên cho khung huấn luyện */
static void fill_prbs(uint8_t *p, int n, uint32_t seed)
{
    uint32_t x = seed * 2654435761u + 1u;
    for (int i = 0; i < n; i++) {
        x ^= x << 13; x ^= x >> 17; x ^= x << 5;
        p[i] = (uint8_t)x;
    }
}

/* Thử 1 cấu hình: phải gửi đúng liên tiếp TRAIN_FRAMES khung */
static bool train_level(int idx)
{
    for (int k = 0; k < TRAIN_FRAMES; k++) {
        fill_prbs(&s_txbuf[PAYLOAD_OFFSET], TRAIN_PAYLOAD, (uint32_t)(idx * 131 + k));
        tx_res_t r = send_frame(FT_TRAIN, 0, TRAIN_PAYLOAD, idx);
        if (r != RES_ACK) {
            ESP_LOGI(TAG, "DIAG drive=%d rate=%lu k=%d res=%d | rx crc=%lu trunc=%lu spur=%lu",
                     s_st.drive, (unsigned long)s_rates_kbps[idx], k, r,
                     (unsigned long)s_st.rx_crc_err, (unsigned long)s_st.rx_trunc,
                     (unsigned long)s_st.rx_spurious);
            return false;
        }
    }
    return true;
}

/*
 * Huấn luyện: duyệt 2 chiều (độ mạnh dòng ra × tốc độ).
 * Với mỗi drive: tăng tốc độ từ chậm đến nhanh, dừng ở mức đầu tiên bị lỗi.
 * Chọn drive cho tốc độ cao nhất (hoà thì chọn drive yếu hơn: ít nhiễu, ít dội).
 * Tốc độ vận hành = mức cao nhất qua được - TRAIN_MARGIN (chừa biên an toàn).
 */
static bool train(void)
{
    s_st.state = LINK_TRAINING;
    s_st.trainings++;
    int best_idx = -1, best_drive = GPIO_DRIVE_CAP_2;

    /* Khởi động: giao dịch đầu tiên sau reset luôn hỏng (Rx chưa vào nhịp), không được để
     * nó làm hỏng phép đo của cấu hình đầu tiên. Gửi PING ở cấu hình an toàn đến khi có ACK. */
    set_drive(GPIO_DRIVE_CAP_2);
    for (int i = 0; i < 5; i++) {
        if (send_frame(FT_PING, 0, 0, 0) == RES_ACK) {
            break;
        }
    }

    for (int d = 0; d < 4; d++) {
        set_drive(d);
        int max_ok = -1;
        for (int idx = 0; idx < N_RATES; idx++) {
            s_st.rate_idx = idx;
            s_st.rate_kbps = s_rates_kbps[idx];
            if (!train_level(idx)) {
                break;
            }
            max_ok = idx;
        }
        s_st.train_max_kbps[d] = max_ok >= 0 ? (int)s_rates_kbps[max_ok] : -1;
        ESP_LOGI(TAG, "  drive %d: toi da %d kbps", d, s_st.train_max_kbps[d]);
        if (max_ok > best_idx) {
            best_idx = max_ok;
            best_drive = d;
        }
    }

    if (best_idx < 0) {
        ESP_LOGW(TAG, "Huan luyen that bai: khong cau hinh nao dung -> LINK_DOWN");
        return false;
    }
    set_drive(best_drive);
    int op = best_idx - TRAIN_MARGIN;
    if (op < 0) {
        op = 0;
    }
    s_st.rate_idx = op;
    s_st.rate_kbps = s_rates_kbps[op];
    ESP_LOGI(TAG, "Huan luyen xong: drive=%d, toi da %lu kbps -> chon %lu kbps",
             best_drive, (unsigned long)s_rates_kbps[best_idx], (unsigned long)s_rates_kbps[op]);
    return true;
}

static void set_rate(int idx)
{
    s_st.rate_idx = idx;
    s_st.rate_kbps = s_rates_kbps[idx];
}

/*
 * Tx Task (core 0):
 *   TRAINING -> UP <-> (ARF: hạ/tăng tốc) ; UP -> DOWN khi lỗi liên tục ở mức chậm nhất
 *   DOWN: gửi PING mỗi PING_PERIOD_MS; có ACK -> huấn luyện lại -> UP
 * Khung DATA chưa được ACK luôn được giữ lại và gửi lại => không mất dữ liệu.
 */
static void tx_task(void *arg)
{
    (void)arg;
    uint8_t seq = 0;
    int pending = 0;            /* số byte của khung DATA đang chờ ACK (0 = không có) */
    int fail_streak = 0, ok_streak = 0;
    bool probing = false;

    vTaskDelay(pdMS_TO_TICKS(200));  /* chờ Rx task sẵn sàng */
    s_st.state = train() ? LINK_UP : LINK_DOWN;

    for (;;) {
        if (s_st.state == LINK_DOWN) {
            vTaskDelay(pdMS_TO_TICKS(PING_PERIOD_MS));
            set_drive(GPIO_DRIVE_CAP_2);
            set_rate(0);
            if (send_frame(FT_PING, 0, 0, 0) == RES_ACK) {
                ESP_LOGI(TAG, "PING co tra loi -> ket noi phuc hoi, huan luyen lai");
                if (train()) {
                    s_st.state = LINK_UP;
                    fail_streak = ok_streak = 0;
                    probing = false;
                }
                else {
                    s_st.state = LINK_DOWN;
                }
            }
            continue;
        }

        if (pending == 0) {
            /* Lấy tối đa 1 khung; chờ tối đa 2 ms để gom đầy khung (giống Nagle) */
            size_t n = xStreamBufferReceive(s_tx_stream, &s_txbuf[PAYLOAD_OFFSET],
                                            LINK_MAX_PAYLOAD, pdMS_TO_TICKS(2));
            if (n == 0) {
                continue;
            }
            pending = (int)n;
        }

        const tx_res_t r = send_frame(FT_DATA, seq, pending, s_st.rate_idx);

        if (r == RES_ACK || r == RES_PAUSE) {
            s_st.tx_frames_ok++;
            s_st.tx_bytes_ok += pending;
            pending = 0;
            seq++;
            fail_streak = 0;
            probing = false;
            if (r == RES_PAUSE) {
                s_st.tx_pause++;
                vTaskDelay(1);          /* nhường thời gian cho bên nhận xử lý */
            }
            if (++ok_streak >= PROBE_UP_AFTER && s_st.rate_idx < N_RATES - 1) {
                ok_streak = 0;
                probing = true;         /* ARF: thử tăng 1 mức */
                set_rate(s_st.rate_idx + 1);
                s_st.rate_up++;
            }
            continue;
        }

        if (r == RES_BUSY) {
            s_st.tx_busy++;
            vTaskDelay(1);              /* không phải lỗi đường truyền: giữ nguyên tốc độ */
            continue;
        }

        /* Lỗi: NACK / không trả lời / trả lời sai -> gửi lại cùng seq */
        s_st.tx_retries++;
        if (r == RES_NACK) {
            s_st.tx_nack++;
        }
        else if (r == RES_NORESP) {
            s_st.tx_noresp++;
        }
        else {
            s_st.tx_badresp++;
        }
        ok_streak = 0;
        fail_streak++;

        if (probing) {                  /* thử tăng thất bại -> quay lại ngay */
            probing = false;
            fail_streak = 0;
            set_rate(s_st.rate_idx - 1);
            s_st.rate_down++;
        }
        else if (fail_streak >= FALLBACK_AFTER && s_st.rate_idx > 0) {
            fail_streak = 0;
            set_rate(s_st.rate_idx - 1);
            s_st.rate_down++;
            ESP_LOGW(TAG, "Loi lien tiep -> ha toc do xuong %lu kbps", (unsigned long)s_st.rate_kbps);
        }
        else if (s_st.rate_idx == 0 && fail_streak >= LINK_DOWN_AFTER) {
            s_st.state = LINK_DOWN;
            s_st.link_down_cnt++;
            ESP_LOGW(TAG, "Mat ket noi (%d lan loi o toc do thap nhat) -> LINK_DOWN", fail_streak);
            fail_streak = 0;
        }
    }
}

/* =========================================================================
 *                               PHÍA RX
 * ========================================================================= */

/* Chờ CLK đổi mức. Đọc CLK và DAT trong cùng 1 lần đọc GPIO_IN. */
static inline __attribute__((always_inline)) bool rx_wait_edge(uint32_t *in_out, uint32_t timeout)
{
    const uint32_t t0 = cc();
    for (;;) {
        const uint32_t in = REG_READ(GPIO_IN_REG);
        if ((in ^ s_rx_last) & RX_CLK_M) {
            s_rx_last = in;
            *in_out = in;
            return true;
        }
        if (cc() - t0 > timeout) {
            return false;
        }
    }
}

static IRAM_ATTR bool rx_read_bytes(uint8_t *dst, int n)
{
    uint32_t in;
    for (int i = 0; i < n; i++) {
        uint32_t b = 0;
        for (int k = 0; k < 8; k++) {
            if (!rx_wait_edge(&in, US2CYC(T_IDLE_US))) {
                return false;
            }
            b = (b << 1) | ((in >> PIN_RX_DAT) & 1u);
        }
        dst[i] = (uint8_t)b;
    }
    return true;
}

/* Chờ đến khi CLK lặng T_IDLE. Trả về số cạnh thừa đã gặp (có giới hạn). */
static IRAM_ATTR int rx_wait_quiet(void)
{
    uint32_t in;
    int extra = 0;
    while (rx_wait_edge(&in, US2CYC(T_IDLE_US))) {
        if (++extra > (LINK_MAX_PAYLOAD + FRAME_OVERHEAD) * 8) {
            break;
        }
    }
    return extra;
}

/* Pha trả lời: Rx lái DAT, mỗi cạnh CLK của Tx thì đặt bit tiếp theo */
static IRAM_ATTR void rx_respond(uint16_t w)
{
    uint32_t in;
    REG_WRITE(GPIO_OUT_W1TS_REG, RX_DAT_M);         /* start bit = 1 */
    REG_WRITE(GPIO_ENABLE_W1TS_REG, RX_DAT_M);
    for (int i = 15; i >= 0; i--) {
        if (!rx_wait_edge(&in, US2CYC(T_RESP_EDGE_US))) {
            goto release;
        }
        REG_WRITE(((w >> i) & 1u) ? GPIO_OUT_W1TS_REG : GPIO_OUT_W1TC_REG, RX_DAT_M);
    }
    rx_wait_edge(&in, US2CYC(T_RESP_EDGE_US));      /* cạnh 17 */
release:
    REG_WRITE(GPIO_OUT_W1TC_REG, RX_DAT_M);
    REG_WRITE(GPIO_ENABLE_W1TC_REG, RX_DAT_M);
}

typedef enum { RXR_NOTHING, RXR_NEW_DATA, RXR_OK_OTHER, RXR_DUP, RXR_BUSY, RXR_CRC, RXR_TRUNC } rx_res_t;

static uint32_t be32(const uint8_t *p)
{
    return ((uint32_t)p[0] << 24) | ((uint32_t)p[1] << 16) | ((uint32_t)p[2] << 8) | p[3];
}

/* Nhận 1 khung và trả lời. Chạy trong vùng găng (ngắt core 1 bị tắt). */
static IRAM_ATTR rx_res_t rx_frame(uint32_t free_space, int last_seq, uint16_t *out_len)
{
    uint32_t in;
    s_rx_last = REG_READ(GPIO_IN_REG);

    /* 1. Dò từ đồng bộ: dịch từng bit vào thanh ghi 32 bit */
    uint32_t sr = 0;
    int nb = 0;
    for (;;) {
        if (!rx_wait_edge(&in, nb == 0 ? US2CYC(T_HUNT_US) : US2CYC(T_IDLE_US))) {
            return RXR_NOTHING;
        }
        sr = (sr << 1) | ((in >> PIN_RX_DAT) & 1u);
        if (sr == SYNC_WORD) {
            break;
        }
        if (++nb > HUNT_MAX_BITS) {
            rx_wait_quiet();
            return RXR_NOTHING;
        }
    }

    /* 2. Header: type, seq, len */
    if (!rx_read_bytes(s_rxbuf, 4)) {
        rx_respond((R_NACK << 8) | 0xFF);
        return RXR_TRUNC;
    }
    const uint8_t type = s_rxbuf[0], seq = s_rxbuf[1];
    const uint16_t len = (uint16_t)((s_rxbuf[2] << 8) | s_rxbuf[3]);
    if (len > LINK_MAX_PAYLOAD || (type != FT_DATA && type != FT_TRAIN && type != FT_PING)) {
        rx_wait_quiet();
        rx_respond((R_NACK << 8) | seq);
        return RXR_TRUNC;
    }

    /* 3. Payload + CRC */
    if (!rx_read_bytes(&s_rxbuf[4], len + 4)) {
        rx_respond((R_NACK << 8) | seq);
        return RXR_TRUNC;
    }

    /* 4. Chờ Tx dừng hẳn; nếu còn cạnh thừa => lệch bit => khung hỏng */
    const int extra = rx_wait_quiet();
    const bool crc_ok = esp_rom_crc32_le(0, s_rxbuf, 4 + len) == be32(&s_rxbuf[4 + len]);
    if (extra || !crc_ok) {
        rx_respond((R_NACK << 8) | seq);
        return RXR_CRC;
    }

    /* 5. Quyết định trả lời */
    if (type != FT_DATA) {
        rx_respond((R_ACK << 8) | seq);
        return RXR_OK_OTHER;
    }
    if (seq == last_seq) {                      /* trùng: ACK trước bị mất, Tx gửi lại */
        rx_respond((R_ACK << 8) | seq);
        return RXR_DUP;
    }
    if (len > free_space) {                     /* không đủ chỗ: từ chối, chưa nhận */
        rx_respond((R_BUSY << 8) | seq);
        return RXR_BUSY;
    }
    const bool nearly_full = (free_space - len) < 2 * LINK_MAX_PAYLOAD;
    rx_respond(((nearly_full ? R_ACK_PAUSE : R_ACK) << 8) | seq);
    *out_len = len;
    return RXR_NEW_DATA;
}

/* ISR cạnh CLK: tắt ngắt của chân (tránh bão ngắt) rồi đánh thức Rx Task */
static void IRAM_ATTR rx_clk_isr(void *arg)
{
    (void)arg;
    gpio_ll_intr_disable(&GPIO, PIN_RX_CLK);
    BaseType_t woken = pdFALSE;
    vTaskNotifyGiveFromISR(s_rx_task, &woken);
    if (woken) {
        portYIELD_FROM_ISR();
    }
}

/* Bật lại ngắt CLK (xoá trạng thái cũ trước). Gọi trong vùng găng ngay sau giao dịch
 * để cạnh đánh thức của khung kế tiếp không bị lỡ. */
static inline void rx_arm(void)
{
    gpio_ll_clear_intr_status(&GPIO, RX_CLK_M);
    gpio_ll_intr_enable_on_core(&GPIO, 1, PIN_RX_CLK);
}

static void rx_task(void *arg)
{
    (void)arg;
    s_rx_task = xTaskGetCurrentTaskHandle();

    /* Cài ISR từ task chạy trên core 1 => ngắt GPIO được phục vụ trên core 1 */
    ESP_ERROR_CHECK(gpio_install_isr_service(ESP_INTR_FLAG_IRAM));
    ESP_ERROR_CHECK(gpio_set_intr_type(PIN_RX_CLK, GPIO_INTR_ANYEDGE));
    ESP_ERROR_CHECK(gpio_isr_handler_add(PIN_RX_CLK, rx_clk_isr, NULL));
    rx_arm();

    int last_seq = -1;
    for (;;) {
        ulTaskNotifyTake(pdTRUE, portMAX_DELAY);

        if (gpio_get_level(PIN_SIM_CUT) == 0) {     /* giữ nút BOOT: giả lập đứt dây */
            vTaskDelay(1);
            rx_arm();
            continue;
        }

        const uint32_t free_space = xStreamBufferSpacesAvailable(s_rx_stream);
        uint16_t len = 0;

        portENTER_CRITICAL(&s_rx_mux);
        const rx_res_t r = rx_frame(free_space, last_seq, &len);
        rx_arm();
        portEXIT_CRITICAL(&s_rx_mux);

        switch (r) {
        case RXR_NEW_DATA:
            xStreamBufferSend(s_rx_stream, &s_rxbuf[4], len, 0);  /* chắc chắn đủ chỗ */
            last_seq = s_rxbuf[1];
            s_st.rx_frames_ok++;
            break;
        case RXR_DUP:     s_st.rx_dup++;      break;
        case RXR_CRC:     s_st.rx_crc_err++;  break;
        case RXR_TRUNC:   s_st.rx_trunc++;    break;
        case RXR_NOTHING: s_st.rx_spurious++; break;
        default: break;
        }
    }
}

/* =========================================================================
 *                            KHỞI TẠO & API
 * ========================================================================= */

static void gpio_init_all(void)
{
    /* Tx: CLK và DAT đều là input+output (để đọc được DAT trong pha trả lời) */
    gpio_config_t tx = {
        .pin_bit_mask = (1ULL << PIN_TX_CLK) | (1ULL << PIN_TX_DAT),
        .mode = GPIO_MODE_INPUT_OUTPUT,
        .pull_down_en = GPIO_PULLDOWN_ENABLE,   /* DAT nhả ra thì về 0 */
        .intr_type = GPIO_INTR_DISABLE,
    };
    ESP_ERROR_CHECK(gpio_config(&tx));

#if !LINK_LOOPBACK_NO_WIRE
    gpio_config_t rx_clk = {
        .pin_bit_mask = 1ULL << PIN_RX_CLK,
        .mode = GPIO_MODE_INPUT,
        .pull_down_en = GPIO_PULLDOWN_ENABLE,   /* dây rút ra: CLK không thả nổi */
        .intr_type = GPIO_INTR_DISABLE,
    };
    ESP_ERROR_CHECK(gpio_config(&rx_clk));
    gpio_config_t rx_dat = {
        .pin_bit_mask = 1ULL << PIN_RX_DAT,
        .mode = GPIO_MODE_INPUT_OUTPUT,
        .pull_down_en = GPIO_PULLDOWN_ENABLE,
        .intr_type = GPIO_INTR_DISABLE,
    };
    ESP_ERROR_CHECK(gpio_config(&rx_dat));
#endif

    gpio_config_t cut = {
        .pin_bit_mask = 1ULL << PIN_SIM_CUT,
        .mode = GPIO_MODE_INPUT,
        .pull_up_en = GPIO_PULLUP_ENABLE,
    };
    ESP_ERROR_CHECK(gpio_config(&cut));

    /* Mức ban đầu 0; hai chân DAT chưa lái (chỉ lái khi tới lượt) */
    REG_WRITE(GPIO_OUT_W1TC_REG, TX_CLK_M | TX_DAT_M | RX_DAT_M);
    REG_WRITE(GPIO_ENABLE_W1TC_REG, TX_DAT_M | RX_DAT_M);
    s_tx_clk = 0;
}

void link_start(void)
{
    s_tx_stream = xStreamBufferCreate(TX_STREAM_SIZE, 1);
    s_rx_stream = xStreamBufferCreate(RX_STREAM_SIZE, 1);
    /* Tx chờ gom đủ 1 khung (hoặc hết 2 ms) */
    xStreamBufferSetTriggerLevel(s_tx_stream, LINK_MAX_PAYLOAD);
    configASSERT(s_tx_stream && s_rx_stream);

    gpio_init_all();
    for (int i = 0; i < 4; i++) {
        s_st.train_max_kbps[i] = -1;
    }

    xTaskCreatePinnedToCore(rx_task, "link_rx", 4096, NULL, configMAX_PRIORITIES - 2, NULL, 1);
    xTaskCreatePinnedToCore(tx_task, "link_tx", 4096, NULL, configMAX_PRIORITIES - 2, NULL, 0);
}

size_t link_send(const void *data, size_t len, TickType_t timeout)
{
    return xStreamBufferSend(s_tx_stream, data, len, timeout);
}

size_t link_recv(void *buf, size_t maxlen, TickType_t timeout)
{
    return xStreamBufferReceive(s_rx_stream, buf, maxlen, timeout);
}

void link_get_stats(link_stats_t *out)
{
    memcpy(out, (const void *)&s_st, sizeof(*out));
}

const char *link_state_name(link_state_t s)
{
    switch (s) {
    case LINK_TRAINING: return "TRAINING";
    case LINK_UP:       return "UP";
    case LINK_DOWN:     return "DOWN";
    default:            return "?";
    }
}

int link_rate_count(void)
{
    return N_RATES;
}

uint32_t link_rate_kbps(int idx)
{
    return s_rates_kbps[idx];
}
