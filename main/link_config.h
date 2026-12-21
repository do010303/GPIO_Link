/*
 * link_config.h — Cấu hình chân và tham số giao thức
 *
 * Đấu dây (2 dây tín hiệu, cùng 1 board nên GND đã chung):
 *
 *     GPIO18 (TX_CLK) ───────── GPIO21 (RX_CLK)     dây 1: đồng hồ, Tx -> Rx
 *     GPIO19 (TX_DAT) ───────── GPIO22 (RX_DAT)     dây 2: dữ liệu, 2 chiều
 */
#pragma once

/* 1 = chạy thử KHÔNG cần dây: Tx và Rx dùng chung chân (đi vòng qua GPIO Matrix).
 *     Chỉ để phát triển/kiểm tra logic, KHÔNG dùng khi đo theo độ dài dây. */
#define LINK_LOOPBACK_NO_WIRE   0

#define PIN_TX_CLK      18
#define PIN_TX_DAT      19
#if LINK_LOOPBACK_NO_WIRE
#define PIN_RX_CLK      PIN_TX_CLK
#define PIN_RX_DAT      PIN_TX_DAT
#else
#define PIN_RX_CLK      21
#define PIN_RX_DAT      22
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
#define PING_PERIOD_MS      100  /* khi mất kết nối: gửi PING mỗi 100 ms */

/* ---------- Bộ đệm ứng dụng ---------- */
#define TX_STREAM_SIZE      (16 * 1024)
#define RX_STREAM_SIZE      (16 * 1024)
