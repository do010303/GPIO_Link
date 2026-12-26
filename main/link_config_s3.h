/*
 * link_config_s3.h — Cấu hình chân và tham số giao thức cho ESP32-S3
 *
 * Đấu dây (2 dây tín hiệu, cùng 1 board nên GND đã chung):
 *
 *     GPIO4 (TX_CLK) ───────── GPIO6 (RX_CLK)     dây 1: đồng hồ, Tx -> Rx
 *     GPIO5 (TX_DAT) ───────── GPIO7 (RX_DAT)     dây 2: dữ liệu, 2 chiều
 *
 * Không dùng chân của ESP32-WROOM-32 được: S3 không có GPIO22, GPIO19/20 là USB,
 * GPIO35-37 nối PSRAM trên bản N16R8.
 */
#pragma once

/* 1 = chạy thử KHÔNG cần dây: Tx và Rx dùng chung chân (đi vòng qua GPIO Matrix).
 *     Chỉ để phát triển/kiểm tra logic, KHÔNG dùng khi đo theo độ dài dây. */
#ifndef LINK_LOOPBACK_NO_WIRE
#define LINK_LOOPBACK_NO_WIRE   0
#endif

#define PIN_TX_CLK      4
#define PIN_TX_DAT      5
#define PIN_CALIB       15      /* chân không dùng, chỉ để đo chi phí ghi GPIO */
#if LINK_LOOPBACK_NO_WIRE
#define PIN_RX_CLK      PIN_TX_CLK
#define PIN_RX_DAT      PIN_TX_DAT
#else
#define PIN_RX_CLK      6
#define PIN_RX_DAT      7
#endif

/* 1 = đọc/ghi chân bằng Dedicated GPIO (lệnh CPU riêng của ESP32-S3, không qua bus APB).
 * 0 = đọc/ghi thanh ghi GPIO như trên ESP32 thường. */
#ifndef LINK_USE_DEDIC_GPIO
#define LINK_USE_DEDIC_GPIO     1
#endif

/* 1 = vòng lấy mẫu rút gọn của Rx: đếm số lần lặp thay vì đọc CCOUNT để kiểm tra timeout. */
#ifndef LINK_FAST_RX
#define LINK_FAST_RX            LINK_USE_DEDIC_GPIO
#endif

/* Nút BOOT (GPIO0): giữ nút = giả lập "đứt dây" (Rx bỏ qua mọi khung).
 * Dùng để demo phát hiện mất kết nối và tự phục hồi mà không cần rút dây. */
#define PIN_SIM_CUT     0

/* ---------- Khung ---------- */
#define LINK_MAX_PAYLOAD    1024        /* byte dữ liệu tối đa / khung */
#define SYNC_WORD           0x1ACFFC1Du /* từ đồng bộ (CCSDS ASM), tự tương quan thấp */
#define HUNT_MAX_BITS       96          /* số bit tối đa dò SYNC trước khi bỏ */

/* ---------- Thời gian (µs) ---------- */
#define T_WAKE_US           40   /* Tx: khoảng lặng sau cạnh đánh thức, chờ Rx thức dậy */
#define HDR_MAX_KBPS        6000 /* SYNC + header gửi tối đa ở tốc độ này, chỉ payload chạy nhanh hơn */
#define T_GAP_NS            1000 /* Tx: dừng nhịp sau SYNC và sau header cho Rx kịp xử lý */
#define T_HUNT_US           300  /* Rx: chờ cạnh đầu tiên sau khi bị đánh thức */
#define T_IDLE_US           20   /* Rx: CLK im lặng chừng này = Tx đã gửi xong (> chu kỳ bit chậm nhất) */
#define T_RESP_WAIT_US      400  /* Tx: chờ Rx báo sẵn sàng trả lời (start bit) */
#define T_RESP_EDGE_US      100  /* Rx: chờ cạnh CLK trong pha trả lời */
#define T_RESP_BIT_NS       1500 /* Tx: thời gian 1 bit của ACK (cố định, chậm, an toàn) */
#define T_GUARD_US          5    /* khoảng bảo vệ khi đổi chiều đường DATA */
#define T_HOLDOFF_US        250  /* Tx: chờ sau khi không có trả lời, đảm bảo Rx đã nhả DATA */

/* ---------- Thích nghi ---------- */
#define TRAIN_PAYLOAD       512  /* byte / khung huấn luyện */
#define TRAIN_FRAMES        8    /* số khung phải đúng hết ở 1 mức tốc độ */
#define TRAIN_MARGIN        1    /* lùi lại 1 mức so với mức nhanh nhất qua được */
#define FALLBACK_AFTER      2    /* lỗi liên tiếp -> hạ 1 mức */
#define PROBE_UP_AFTER      300  /* khung đúng liên tiếp -> thử tăng 1 mức */
#define LINK_DOWN_AFTER     8    /* lỗi liên tiếp ở mức chậm nhất -> coi như mất kết nối */
#define PING_STABLE         5    /* số PING liên tiếp phải có ACK rồi mới huấn luyện lại (chờ đầu cắm hết chập chờn) */
#define PING_PERIOD_MS      100  /* khi mất kết nối: gửi PING mỗi 100 ms */

/* ---------- Bộ đệm ứng dụng ---------- */
#define TX_STREAM_SIZE      (16 * 1024)
#define RX_STREAM_SIZE      (16 * 1024)
