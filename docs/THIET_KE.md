# Thiết kế giao thức truyền 2 dây bằng GPIO và cơ chế thích nghi

## 1. Tổng quan

```
              ESP32-WROOM-32 (1 board)
 ┌───────────── core 0 ─────────────┐   ┌───────────── core 1 ─────────────┐
 │ producer ─► [tx stream 16 KB]    │   │   [rx stream 16 KB] ─► consumer  │
 │                 │                │   │          ▲                       │
 │              Tx Task             │   │       Rx Task ◄── ngắt GPIO      │
 │   GPIO18 (TX_CLK) ───────────────┼───┼──► GPIO21 (RX_CLK)    dây 1      │
 │   GPIO19 (TX_DAT) ◄──────────────┼───┼──► GPIO22 (RX_DAT)    dây 2      │
 └──────────────────────────────────┘   └──────────────────────────────────┘
```

- **Tx Task** chạy trên core 0, **Rx Task** chạy trên core 1. Hai task chỉ trao đổi dữ liệu qua 2 dây; không dùng bộ nhớ chung để truyền dữ liệu hay báo ACK.
- Không dùng UART/SPI/I2C/I2S. Mọi bit đều do CPU ghi/đọc trực tiếp các thanh ghi `GPIO_OUT_W1TS/W1TC`, `GPIO_ENABLE_W1TS/W1TC`, `GPIO_IN` (bit-bang).
- Ứng dụng chỉ thấy một **luồng byte tin cậy**: gọi `link_send()` để gửi và `link_recv()` để nhận.

## 2. Chức năng của 2 dây

| Dây | Chiều | Chức năng |
|---|---|---|
| **CLK** | Tx → Rx | Đồng hồ: Tx **đảo mức sau mỗi bit**, nên cả cạnh lên lẫn cạnh xuống đều mang 1 bit (kiểu DDR). Tx cũng tạo cạnh "đánh thức" Rx và cấp nhịp cho pha trả lời |
| **DAT** | 2 chiều (bán song công) | Tx gửi dữ liệu khung, sau đó **đổi chiều** để Rx gửi ACK/NACK về |

### Vì sao chọn "đồng hồ riêng + dữ liệu", không chọn kiểu UART 1 dây?

| Tiêu chí | Đồng bộ (CLK + DAT) ✅ | Bất đồng bộ kiểu UART (1 dây, lấy mẫu dư) |
|---|---|---|
| Rx có cần biết tốc độ không | **Không**: Rx đi theo cạnh CLK | Có: phải thống nhất baud trước |
| Lệch tần số / jitter giữa 2 task | Không ảnh hưởng | Tích luỹ dọc theo khung, cần start bit và bit nhồi |
| Tốc độ tối đa so với tốc độ lấy mẫu của Rx | ≈ 1 bit / 2 lần đọc | ≈ 1 bit / 3–8 lần đọc (lấy mẫu dư) |
| Kênh phản hồi | Có, nhờ đổi chiều dây DAT | Phải dành 1 dây riêng cho phản hồi |

Ưu điểm quan trọng nhất là **Rx không cần biết tốc độ**. Vì vậy cơ chế thích nghi chỉ cần đổi tốc độ ở phía Tx, không phải "thương lượng" với Rx. Rx luôn đúng ở mọi tốc độ, miễn là nó kịp thấy từng cạnh CLK.

## 3. Biểu diễn bit và lấy mẫu

```
bit:        b7      b6      b5      b4
DAT:   ═╳═══════╳═══════╳═══════╳═══════
CLK:   _____|‾‾‾‾‾‾‾|_______|‾‾‾‾‾‾‾|____
            ↑       ↑       ↑       ↑      Rx đọc DAT khi thấy CLK đổi mức
       |setup|hold |
       |<-- Tbit -->|
```

- **Tx**, với mỗi bit: ghi DAT → chờ `setup = Tbit/2` → đảo CLK → chờ tới hết `Tbit`. Thời điểm được tính theo lịch tuyệt đối (`t += period`) bằng bộ đếm chu kỳ CPU (`CCOUNT`, 240 MHz, độ phân giải 4,2 ns), nên sai số không cộng dồn.
- **Rx**: vòng lặp đọc liên tục thanh ghi `GPIO_IN`. Khi bit CLK khác lần đọc trước, Rx lấy bit DAT **từ chính lần đọc đó**: CLK và DAT được chụp cùng lúc, không có độ trễ giữa hai lần đọc.
- **Điều kiện đúng:**
  - *Setup:* DAT phải ổn định trước khi Rx thấy CLK đổi. Tx đã đặt DAT trước một nửa chu kỳ bit.
  - *Hold:* lần đọc phát hiện cạnh phải xảy ra trước khi Tx đổi DAT cho bit kế tiếp, tức `L_rx < Tbit/2`. Trong đó `L_rx` là thời gian 1 vòng lấy mẫu của Rx.
  - Rx không được bỏ sót cạnh: hai cạnh CLK liên tiếp phải cách nhau nhiều hơn một vòng lấy mẫu của Rx.

  ⇒ Tốc độ tối đa bị giới hạn bởi **thời gian đọc thanh ghi GPIO qua bus APB**. Chương trình đo giá trị này lúc khởi động (dòng `Hieu chuan:` trong log).

## 4. Cấu trúc khung và đồng bộ khung

```
[AA AA] [1A CF FC 1D] [type][seq][len_hi][len_lo] [payload: 0..1024 B] [CRC32: 4 B]
 preamble   SYNC 32 bit  └──────── header ───────┘                     (tính trên header+payload)
```

| Trường | Ý nghĩa |
|---|---|
| Preamble `AA AA` | Cho Rx thêm thời gian nếu thức dậy muộn |
| SYNC `0x1ACFFC1D` | Từ đồng bộ (ASM của chuẩn CCSDS), tự tương quan thấp. Rx dịch từng bit vào thanh ghi 32 bit đến khi khớp, từ đó biết chính xác ranh giới byte |
| `type` | `D1` = DATA, `7A` = TRAIN (huấn luyện), `91` = PING (thăm dò khi mất kết nối) |
| `seq` | Số thứ tự 8 bit, dùng cho ARQ |
| `len` | Độ dài payload. Rx kiểm tra `len ≤ 1024` trước khi đọc tiếp |
| CRC32 | Phát hiện lỗi bit, lệch bit, mất bit |

**Truyền được nhị phân bất kỳ:** vì có đồng hồ riêng nên dữ liệu toàn 0 hoặc toàn 1 vẫn tạo đủ cạnh CLK. Không cần nhồi bit hay mã hoá đường truyền. Độ dài khung lấy từ trường `len`, nên payload chứa byte giống SYNC cũng không sao.

## 5. Một giao dịch: đánh thức → khung → đổi chiều → trả lời

```
CLK  _|‾‾‾‾(lặng 40µs)‾‾|_|‾|_ ... _|‾‾‾‾(lặng ≥20µs)‾‾‾‾‾‾|_|‾|_ ...(17 cạnh) ‾|____
       ↑ cạnh đánh thức  └──── khung dữ liệu ────┘                 └── pha trả lời ──┘
DAT  ══ Tx lái ═══════════════════════════════╗ nhả  ┌ Rx lái: start '1' + 16 bit ┐ nhả
                                              ╚══════╛                            
```

1. **Đánh thức.** Khi rảnh, Rx Task ngủ chờ ngắt GPIO trên CLK (cạnh bất kỳ), nên không tốn CPU. Tx đảo CLK một lần rồi chờ `T_WAKE = 40 µs`. ISR tắt ngắt của chân CLK (tránh bão ngắt ở tốc độ MHz) và đánh thức Rx Task.
2. **Khung.** Rx vào vùng găng, dò SYNC, đọc header, payload và CRC.
3. **Đổi chiều.** Tx nhả DAT ngay sau bit cuối (ghi 0 rồi tắt output enable). Rx chỉ được lái DAT sau khi **CLK lặng ≥ `T_IDLE` (20 µs)**. Đây là dấu hiệu chắc chắn Tx đã gửi xong và đã nhả dây, nên **hai bên không bao giờ cùng lái DAT**.
4. **Trả lời.** Rx đặt start bit = 1. Tx thấy DAT lên 1 (3 lần đọc liên tiếp, để chống nhiễu) rồi cấp 16 cạnh CLK. Sau mỗi cạnh, Rx đặt 1 bit và Tx đọc sau 1,5 µs. Từ trả lời 16 bit = `(mã << 8) | seq`.
   - Pha này luôn chạy ở **tốc độ cố định, chậm và an toàn**, nên phản hồi vẫn tin cậy ngay cả khi dữ liệu đang được thử ở tốc độ quá nhanh.
5. **Kết thúc.** Cạnh thứ 17 báo Rx nhả DAT. Tx chờ `T_GUARD = 5 µs` rồi mới lái lại.

| Mã | Ý nghĩa | Tx xử lý |
|---|---|---|
| `A5` ACK | Nhận đúng | Gửi khung kế tiếp |
| `A6` ACK_PAUSE | Nhận đúng, bộ đệm Rx sắp đầy | Gửi khung kế tiếp sau 1 ms |
| `3C` BUSY | Bộ đệm Rx đầy, chưa nhận | Chờ 1 ms rồi gửi lại, **không hạ tốc độ** |
| `5A` NACK | CRC sai / khung cụt / thừa bit | Gửi lại, tính là lỗi kênh |
| *(không có start bit trong 400 µs)* | Timeout: Rx không nghe thấy, dây đứt… | Chờ `T_HOLDOFF = 250 µs` để chắc chắn Rx đã nhả dây, rồi gửi lại |

## 6. Độ tin cậy: đúng nội dung, đúng kích thước, đúng thứ tự

- **Stop-and-Wait ARQ:** Tx giữ khung cho đến khi nhận ACK đúng `seq`, chưa có ACK thì gửi lại cùng `seq`.
- **Chống trùng lặp:** nếu ACK bị mất, Tx sẽ gửi lại khung mà Rx đã nhận. Rx thấy `seq` trùng với khung vừa giao thì ACK nhưng **không giao lại** cho ứng dụng.
- **Thứ tự:** chỉ có 1 khung "đang bay" tại mỗi thời điểm, nên thứ tự được bảo toàn tự nhiên.
- **Phát hiện lệch bit:** nếu Rx bỏ sót hoặc thừa một cạnh, khung sẽ bị cụt (Rx chờ cạnh và bị timeout) hoặc có cạnh thừa sau CRC (`rx_wait_quiet` đếm được). Cả hai trường hợp đều trả **NACK**. Trường hợp còn lại bị CRC32 bắt.
- **Điều khiển luồng:** Rx kiểm tra chỗ trống trong bộ đệm **trước khi** ACK. Rx không bao giờ ACK một khung mà nó không lưu được.
- **Kiểm chứng:** pha 1 của `main.c` gửi đúng 1 048 583 byte, cắt thành các mẩu kích thước ngẫu nhiên. Bên nhận sinh lại cùng chuỗi giả ngẫu nhiên và so **từng byte**. Sau đó bên nhận chờ thêm 500 ms để chắc chắn không có byte thừa.

## 7. Cơ chế thích nghi

Hai "núm vặn" ở phía Tx:
1. **Tốc độ bit:** 14 mức, từ 250 kbps đến 8 Mbps.
2. **Độ mạnh dòng ra (drive) của GPIO**, mức 0..3 (≈ 5/10/20/40 mA). Dây dài có điện dung lớn, cần drive mạnh để cạnh dốc. Ngược lại, drive quá mạnh trên dây dài gây dội (ringing), có thể sinh cạnh CLK giả.

Rx không cần biết cấu hình (xem mục 2).

### 7.1. Huấn luyện (link training): khi khởi động và sau mỗi lần phục hồi

```
for drive in 0..3:
    for tốc độ từ chậm đến nhanh:
        gửi 8 khung TRAIN (512 B dữ liệu giả ngẫu nhiên)
        nếu có 1 khung không được ACK ngay lần đầu -> dừng
    max[drive] = mức nhanh nhất mà cả 8 khung đều qua
chọn drive có max lớn nhất (hoà thì chọn drive yếu hơn)
tốc độ vận hành = max - 1 mức (biên an toàn)
```

- Không biết trước độ dài dây: chính các khung thử sẽ "đo" kênh truyền.
- Dùng dữ liệu giả ngẫu nhiên để có đủ mọi tổ hợp bit.
- Biên an toàn 1 mức (~15 %) vì 8 khung chỉ ước lượng được tỉ lệ lỗi một cách thô.

### 7.2. Lúc chạy: ARF (Auto Rate Fallback, giống Wi-Fi 802.11)

- **2 lỗi liên tiếp** (NACK, timeout hoặc trả lời sai) thì **hạ 1 mức**.
- **300 khung đúng liên tiếp** thì **thử tăng 1 mức**. Nếu khung thử đầu tiên lỗi thì quay lại ngay.
  Nhờ vậy link bám được thay đổi của kênh (cắm dây khác, nhiễu tăng/giảm) mà không cần huấn luyện lại.
- BUSY/PAUSE do bên nhận bận, không phải lỗi kênh, nên **không** làm hạ tốc độ.

### 7.3. Mất kết nối và phục hồi

```
          huấn luyện OK                    8 lỗi liên tiếp ở mức chậm nhất
TRAINING ───────────────► UP ────────────────────────────────────────────► DOWN
    ▲                    ◄─┘ lỗi: gửi lại / hạ tốc độ                       │
    └────────────── PING (mỗi 100 ms, mức chậm nhất) được ACK ◄────────────┘
```

- Rút dây hoặc giữ nút BOOT (giả lập đứt dây) → Tx nhận liên tiếp timeout → hạ dần về 250 kbps → chuyển sang **DOWN**.
- Ở DOWN, Tx gửi PING mỗi 100 ms. Cắm dây lại → PING được ACK → **huấn luyện lại** (độ dài dây có thể đã khác) → UP.
- Dữ liệu đang chờ ACK vẫn được giữ, nên **không mất dữ liệu** qua sự cố. Ứng dụng chỉ bị chậm lại, vì `link_send` bị chặn khi bộ đệm đầy.
- Phía Rx: mọi lần chờ cạnh đều có timeout, nên dây đứt giữa khung chỉ làm Rx bỏ khung đó và quay lại ngủ.

## 8. Đảm bảo thời gian thực

| Kỹ thuật | Lý do |
|---|---|
| Tx ghim vào core 0, Rx ghim vào core 1, cả hai ưu tiên cao nhất | Hai bên chạy song song thật sự |
| Vòng gửi/nhận khung nằm trong `portENTER_CRITICAL` (tắt ngắt core đó) | Ngắt tick hay chuyển task giữa khung sẽ làm Rx bỏ sót cạnh |
| Hàm nóng đặt trong IRAM (`IRAM_ATTR`) | Tránh trễ do cache flash bị miss |
| Đọc/ghi trực tiếp thanh ghi, `W1TS/W1TC` | Nhanh hơn nhiều so với `gpio_set_level` |
| Rx bật lại ngắt CLK **ngay trong vùng găng**, trước khi thoát | Cạnh đánh thức của khung kế tiếp không bị lỡ |
| Vùng găng dài nhất ≈ 33 ms (khung 1 KB ở 250 kbps) | Nhỏ hơn interrupt watchdog (đã đặt 800 ms) |

## 9. Phân tích hiệu năng

Thời gian 1 giao dịch với payload L byte và chu kỳ bit Tb:

```
T = T_wake + (14 + L)·8·Tb + T_idle + T_crc_rx + T_ack + T_phần_mềm
  ≈ 40 µs  + (14 + L)·8·Tb + 20 µs  + ~30 µs   + ~30 µs + ~50 µs

Goodput = 8·L / T
```

Ví dụ với L = 1024 B:

| Tốc độ bit | Thời gian dữ liệu | Overhead ≈ | Goodput lý thuyết | Hiệu suất |
|---|---|---|---|---|
| 1 Mbps | 8,30 ms | 0,17 ms | ~980 kbps | 98 % |
| 4 Mbps | 2,08 ms | 0,17 ms | ~3,6 Mbps | 92 % |
| 8 Mbps | 1,04 ms | 0,17 ms | ~6,9 Mbps | 86 % |

### Các yếu tố giới hạn (xếp theo mức ảnh hưởng)

1. **Tốc độ đọc thanh ghi GPIO qua bus APB** của Rx: khoảng vài chục chu kỳ CPU mỗi lần đọc (xem dòng `Hieu chuan:`). Mỗi bit cần ít nhất ~2 lần đọc, nên đây là trần cứng của bit-bang.
2. **Tốc độ ghi** phía Tx: mỗi bit cần 2 lần ghi APB. Nếu Tb nhỏ hơn chi phí này, tốc độ thực (`actual_kbps` trong log) sẽ thấp hơn tốc độ danh định.
3. **Kênh vật lý:** dây dài → điện dung lớn → cạnh chậm; cảm kháng và phản xạ → dội. Khi đó setup/hold bị vi phạm hoặc xuất hiện cạnh giả, cần hạ tốc độ hoặc đổi drive.
4. **Overhead giao thức:** T_wake, T_idle, ACK, CRC. Khung càng lớn thì overhead càng nhỏ tương đối, nhưng khi kênh xấu thì xác suất hỏng cả khung càng cao.
5. **Stop-and-Wait:** chờ ACK sau mỗi khung. Hai task cùng một board nên trễ lan truyền ≈ 0, mất mát chủ yếu là T_idle + ACK.
6. **CPU cho ứng dụng:** khi link chạy hết tốc độ, producer/consumer chỉ còn ít thời gian CPU. Cơ chế BUSY/PAUSE giữ an toàn dữ liệu nhưng làm giảm goodput một chút.

## 10. Hạn chế và hướng cải tiến

- Có thể thêm **bộ lọc chống nhiễu** ở Rx (đòi hỏi CLK mới ổn định qua 2 lần đọc), bật qua một cờ trong header khi dây rất dài.
- Có thể **thích nghi cả kích thước khung**: kênh xấu thì dùng khung nhỏ.
- Thay Stop-and-Wait bằng **Go-Back-N** để giảm thời gian chờ ACK.
- **Tinh chỉnh tỉ lệ setup/hold** theo từng mức tốc độ, thay vì cố định 50/50.

## 11. Câu hỏi bảo vệ thường gặp

| Câu hỏi | Trả lời ngắn |
|---|---|
| Vì sao Rx không cần biết tốc độ? | Rx lấy mẫu theo cạnh CLK của Tx, nên Tx nhanh hay chậm thì Rx vẫn đọc đúng, miễn là kịp thấy từng cạnh |
| Vì sao đổi mức CLK mỗi bit, không phải 1 xung mỗi bit? | Mỗi cạnh = 1 bit, nên tốc độ gấp đôi với cùng tần số đổi mức trên dây |
| Làm sao tránh hai bên cùng lái DAT? | Có quy tắc giữ quyền: Tx nhả trước, Rx chỉ lái khi CLK lặng ≥ 20 µs; Rx nhả ở cạnh 17, Tx chờ 5 µs mới lái; timeout thì Tx chờ 250 µs |
| Mất ACK thì sao? | Tx gửi lại cùng seq; Rx nhận ra trùng thì ACK lại nhưng không giao dữ liệu lần 2 |
| Rx bỏ sót 1 cạnh thì sao? | Khung bị lệch 1 bit: hoặc cụt (timeout), hoặc CRC sai, đều trả NACK; Tx gửi lại; lỗi lặp lại thì ARF hạ tốc độ |
| Làm sao biết dây đã nối lại? | Ở trạng thái DOWN, Tx gửi PING mỗi 100 ms; có ACK thì huấn luyện lại rồi chạy tiếp |
| Vì sao phải tắt ngắt khi truyền? | Một ngắt (tick 1 ms, chuyển task) làm vòng lặp dừng vài µs, đủ để bỏ sót nhiều cạnh ở tốc độ MHz |
| Không dùng bộ nhớ chung có vi phạm đề bài không? | Không: ACK, thích nghi và phục hồi đều đi qua dây. Stream buffer chỉ là giao diện giữa task ứng dụng và task link trên cùng một core |
