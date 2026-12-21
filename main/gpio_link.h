/*
 * gpio_link.h — Giao diện truyền thông 2 dây giữa Tx Task (core 0) và Rx Task (core 1)
 *
 * Ứng dụng chỉ cần:
 *   link_start();                      // khởi tạo, tự huấn luyện đường truyền
 *   link_send(buf, n, timeout);        // ghi dữ liệu nhị phân bất kỳ
 *   link_recv(buf, max, timeout);      // đọc ra đúng thứ tự, đúng nội dung
 */
#pragma once
#include <stddef.h>
#include <stdint.h>
#include "freertos/FreeRTOS.h"

typedef enum {
    LINK_TRAINING = 0,  /* đang dò cấu hình đường truyền */
    LINK_UP,            /* đang truyền dữ liệu */
    LINK_DOWN,          /* mất kết nối, đang gửi PING chờ phục hồi */
} link_state_t;

typedef struct {
    /* Trạng thái và cấu hình hiện tại */
    link_state_t state;
    int      rate_idx;          /* chỉ số trong bảng tốc độ */
    uint32_t rate_kbps;         /* tốc độ bit danh định */
    uint32_t actual_kbps;       /* tốc độ bit thực đo được ở Tx */
    int      drive;             /* độ mạnh dòng ra GPIO Tx: 0..3 */
    int      train_max_kbps[4]; /* kết quả huấn luyện: tốc độ tối đa theo từng drive (-1 = hỏng) */

    /* Phía Tx */
    uint32_t tx_frames_ok;      /* khung DATA được ACK */
    uint64_t tx_bytes_ok;       /* byte dữ liệu được ACK */
    uint32_t tx_retries;        /* số lần phải gửi lại */
    uint32_t tx_nack;           /* Rx báo lỗi CRC / khung hỏng */
    uint32_t tx_noresp;         /* không có trả lời (timeout) */
    uint32_t tx_badresp;        /* trả lời sai định dạng */
    uint32_t tx_busy;           /* Rx đầy bộ đệm, từ chối */
    uint32_t tx_pause;          /* Rx nhận nhưng xin tạm dừng */
    uint32_t rate_up, rate_down, link_down_cnt, trainings;

    /* Phía Rx */
    uint32_t rx_frames_ok;      /* khung DATA mới đã giao cho ứng dụng */
    uint32_t rx_dup;            /* khung trùng (ACK trước bị mất) — đã bỏ */
    uint32_t rx_crc_err;        /* sai CRC hoặc thừa bit */
    uint32_t rx_trunc;          /* khung bị cụt / header sai */
    uint32_t rx_spurious;       /* thức dậy nhưng không thấy SYNC */
} link_stats_t;

void        link_start(void);
size_t      link_send(const void *data, size_t len, TickType_t timeout);
size_t      link_recv(void *buf, size_t maxlen, TickType_t timeout);
void        link_get_stats(link_stats_t *out);
const char *link_state_name(link_state_t s);
int         link_rate_count(void);
uint32_t    link_rate_kbps(int idx);
