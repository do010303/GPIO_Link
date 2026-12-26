/*
 * main_s3.c — Chương trình kiểm thử cho gpio_link_s3 (ESP32-S3)
 *
 * Pha 1 (kiểm tra tính chính xác):
 *   Producer gửi ĐÚNG TEST_BYTES byte giả ngẫu nhiên, cắt thành các mẩu kích thước ngẫu nhiên.
 *   Consumer sinh lại cùng chuỗi và so từng byte -> kiểm tra nội dung, kích thước, thứ tự.
 * Pha 2 (đo goodput, demo thích nghi / mất kết nối):
 *   Truyền liên tục, mỗi giây in thống kê + 1 dòng CSV để vẽ biểu đồ.
 *
 * Task:            core 0                         core 1
 *              link_tx (ưu tiên cao)          link_rx (ưu tiên cao)
 *              producer, stats                consumer
 */
#include <stdio.h>
#include <string.h>
#include <inttypes.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_timer.h"
#include "esp_cpu.h"
#include "soc/gpio_reg.h"
#include "gpio_link.h"
#include "link_config_s3.h"
#if LINK_USE_DEDIC_GPIO
#include "hal/dedic_gpio_cpu_ll.h"
#endif

#define TEST_BYTES      (1024 * 1024 + 7)   /* số lẻ, không chia hết cho kích thước khung */
#define CHUNK_MAX       1500

/* ---------- Bộ sinh chuỗi byte giả ngẫu nhiên, giống hệt ở 2 phía ---------- */
typedef struct { uint32_t x; int k; } prbs_t;

static void prbs_init(prbs_t *g, uint32_t seed) { g->x = seed; g->k = 0; }

static inline uint8_t prbs_next(prbs_t *g)
{
    if (g->k == 0) {
        g->x ^= g->x << 13; g->x ^= g->x >> 17; g->x ^= g->x << 5;
        g->k = 4;
    }
    g->k--;
    return (uint8_t)(g->x >> (8 * g->k));
}

/* ---------- Trạng thái kiểm thử ---------- */
static volatile uint64_t s_sent, s_verified, s_errors;
static volatile int64_t  s_first_error_at = -1;
static volatile int      s_phase = 1;
static volatile int64_t  s_p1_start_us, s_p1_end_us;

static void producer_task(void *arg)
{
    (void)arg;
    static uint8_t buf[CHUNK_MAX];
    prbs_t g, sizes;
    prbs_init(&g, 0xC0FFEE11u);
    prbs_init(&sizes, 12345u);

    /* Chờ huấn luyện xong rồi mới bắt đầu đo */
    link_stats_t st;
    do {
        vTaskDelay(pdMS_TO_TICKS(50));
        link_get_stats(&st);
    } while (st.state != LINK_UP);

    s_p1_start_us = esp_timer_get_time();
    for (;;) {
        size_t n = 1 + ((prbs_next(&sizes) << 8 | prbs_next(&sizes)) % CHUNK_MAX);
        if (s_phase == 1 && s_sent + n > TEST_BYTES) {
            n = (size_t)(TEST_BYTES - s_sent);
        }
        for (size_t i = 0; i < n; i++) {
            buf[i] = prbs_next(&g);
        }
        size_t done = 0;
        while (done < n) {
            done += link_send(buf + done, n - done, portMAX_DELAY);
        }
        s_sent += n;

        if (s_phase == 1 && s_sent == TEST_BYTES) {
            /* Hết pha 1: chờ consumer xác nhận, sau đó truyền liên tục */
            while (s_phase == 1) {
                vTaskDelay(pdMS_TO_TICKS(10));
            }
        }
    }
}

static void consumer_task(void *arg)
{
    (void)arg;
    static uint8_t buf[2048];
    prbs_t g;
    prbs_init(&g, 0xC0FFEE11u);

    for (;;) {
        size_t n = link_recv(buf, sizeof(buf), pdMS_TO_TICKS(1000));
        for (size_t i = 0; i < n; i++) {
            if (buf[i] != prbs_next(&g)) {
                if (s_first_error_at < 0) {
                    s_first_error_at = (int64_t)(s_verified + i);
                }
                s_errors++;
            }
        }
        s_verified += n;

        if (s_phase == 1 && s_verified >= TEST_BYTES) {
            s_p1_end_us = esp_timer_get_time();
            /* Chờ thêm 500 ms: nếu có byte thừa nghĩa là sai kích thước */
            size_t extra = link_recv(buf, sizeof(buf), pdMS_TO_TICKS(500));
            double sec = (s_p1_end_us - s_p1_start_us) / 1e6;
            printf("\n========== PHA 1: KIEM TRA TINH CHINH XAC ==========\n");
            printf("Da gui     : %d byte\n", TEST_BYTES);
            printf("Da nhan    : %" PRIu64 " byte (thua sau khi du: %u byte)\n", s_verified, (unsigned)extra);
            printf("Byte sai   : %" PRIu64 "%s\n", s_errors, s_errors ? "" : " (dung noi dung, dung thu tu)");
            printf("Thoi gian  : %.3f s  -> goodput %.0f kbps\n", sec, TEST_BYTES * 8.0 / sec / 1000.0);
            printf("KET QUA    : %s\n",
                   (s_errors == 0 && s_verified == TEST_BYTES && extra == 0) ? "PASS" : "FAIL");
            printf("====================================================\n\n");
            s_verified += extra;
            s_phase = 2;
        }
    }
}

static void stats_task(void *arg)
{
    (void)arg;
    link_stats_t st;
    uint64_t last_bytes = 0;
    int64_t last_t = esp_timer_get_time();
    printf("CSV,t_s,state,rate_kbps,actual_kbps,drive,goodput_kbps,frames_ok,retries,nack,noresp,busy,rate_down,rate_up,link_down,verified_bytes,errors\n");

    for (;;) {
        vTaskDelay(pdMS_TO_TICKS(1000));
        link_get_stats(&st);
        int64_t now = esp_timer_get_time();
        uint64_t v = s_verified;
        double goodput = (v - last_bytes) * 8.0 / ((now - last_t) / 1e6) / 1000.0;
        last_bytes = v;
        last_t = now;

        printf("[%4lld s] %-8s | %4lu kbps (thuc %4lu) drive=%d | goodput %6.0f kbps | "
               "ok=%lu retry=%lu (nack %lu, timeout %lu) busy=%lu | rx: crc=%lu cut=%lu dup=%lu | "
               "verify %.2f MB, loi=%" PRIu64 "\n",
               now / 1000000, link_state_name(st.state),
               (unsigned long)st.rate_kbps, (unsigned long)st.actual_kbps, st.drive, goodput,
               (unsigned long)st.tx_frames_ok, (unsigned long)st.tx_retries,
               (unsigned long)st.tx_nack, (unsigned long)st.tx_noresp, (unsigned long)st.tx_busy,
               (unsigned long)st.rx_crc_err, (unsigned long)st.rx_trunc, (unsigned long)st.rx_dup,
               v / 1048576.0, s_errors);
        printf("CSV,%lld,%s,%lu,%lu,%d,%.0f,%lu,%lu,%lu,%lu,%lu,%lu,%lu,%lu,%" PRIu64 ",%" PRIu64 "\n",
               now / 1000000, link_state_name(st.state),
               (unsigned long)st.rate_kbps, (unsigned long)st.actual_kbps, st.drive, goodput,
               (unsigned long)st.tx_frames_ok, (unsigned long)st.tx_retries,
               (unsigned long)st.tx_nack, (unsigned long)st.tx_noresp, (unsigned long)st.tx_busy,
               (unsigned long)st.rate_down, (unsigned long)st.rate_up, (unsigned long)st.link_down_cnt,
               v, s_errors);
    }
}

/* Đo chi phí 1 lần đọc / ghi thanh ghi GPIO: giới hạn vật lý của bit-bang */
static void calibrate(void)
{
    const int N = 2000;
    volatile uint32_t sink = 0;
    uint32_t t0 = esp_cpu_get_cycle_count();
    for (int i = 0; i < N; i++) {
        sink ^= REG_READ(GPIO_IN_REG);
    }
    uint32_t rd = esp_cpu_get_cycle_count() - t0;
    t0 = esp_cpu_get_cycle_count();
    for (int i = 0; i < N; i++) {
        REG_WRITE(GPIO_OUT_W1TC_REG, 1u << PIN_CALIB);
    }
    uint32_t wr = esp_cpu_get_cycle_count() - t0;
    printf("Hieu chuan: doc GPIO_IN = %.1f chu ky (%.0f ns), ghi GPIO_OUT = %.1f chu ky (%.0f ns) @ %d MHz\n",
           (double)rd / N, rd * 1000.0 / N / CONFIG_ESP_DEFAULT_CPU_FREQ_MHZ,
           (double)wr / N, wr * 1000.0 / N / CONFIG_ESP_DEFAULT_CPU_FREQ_MHZ,
           CONFIG_ESP_DEFAULT_CPU_FREQ_MHZ);
#if LINK_USE_DEDIC_GPIO
    t0 = esp_cpu_get_cycle_count();
    for (int i = 0; i < N; i++) {
        sink ^= dedic_gpio_cpu_ll_read_in();
    }
    rd = esp_cpu_get_cycle_count() - t0;
    printf("Hieu chuan: doc Dedicated GPIO = %.1f chu ky (%.0f ns), da gom ca vong lap do\n",
           (double)rd / N, rd * 1000.0 / N / CONFIG_ESP_DEFAULT_CPU_FREQ_MHZ);
#endif
    (void)sink;
}

void app_main(void)
{
    printf("\n=== GPIO 2-wire link | CLK: GPIO%d -> GPIO%d | DAT: GPIO%d <-> GPIO%d | %s ===\n",
           PIN_TX_CLK, PIN_RX_CLK, PIN_TX_DAT, PIN_RX_DAT,
           LINK_LOOPBACK_NO_WIRE ? "LOOPBACK (khong day)" : "co day");
    printf("Truy cap chan: %s | vong lay mau Rx: %s\n",
           LINK_USE_DEDIC_GPIO ? "Dedicated GPIO" : "thanh ghi GPIO", LINK_FAST_RX ? "rut gon" : "goc");
    printf("Bang toc do (kbps):");
    for (int i = 0; i < link_rate_count(); i++) {
        printf(" %lu", (unsigned long)link_rate_kbps(i));
    }
    printf("\nGiu nut BOOT de gia lap dut day.\n");
    calibrate();

    link_start();

    xTaskCreatePinnedToCore(producer_task, "producer", 4096, NULL, 5, NULL, 0);
    xTaskCreatePinnedToCore(consumer_task, "consumer", 4096, NULL, 5, NULL, 1);
    xTaskCreatePinnedToCore(stats_task, "stats", 4096, NULL, 6, NULL, 0);
}
