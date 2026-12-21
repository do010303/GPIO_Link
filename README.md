# Đồ án: Truyền thông 2 dây giữa 2 task trên 2 core ESP32 (bit-bang GPIO)

Thông lượng cao, tự thích nghi với độ dài dây, phát hiện lỗi và tự phục hồi.
Không dùng UART/SPI/I2C/I2S, không dùng linh kiện thêm.

| Tài liệu | Nội dung |
|---|---|
| [docs/THIET_KE.md](docs/THIET_KE.md) | Thiết kế giao thức, cơ chế thích nghi, phân tích hiệu năng, câu hỏi bảo vệ |
| [docs/BAO_CAO_THUC_NGHIEM.md](docs/BAO_CAO_THUC_NGHIEM.md) | Mẫu báo cáo thực nghiệm (điền số đo) |
| [docs/BaoCao_BTL_GPIO_Link.docx](docs/BaoCao_BTL_GPIO_Link.docx) | **Báo cáo bài tập lớn** (Word) |
| [results/](results/) | Số đo thực tế: `summary.csv`, log CSV theo từng độ dài dây |

## 1. Phần cứng

- 1 board ESP32 DevKit (ESP32-WROOM-32)
- 2 dây nối. Để đo theo độ dài, chuẩn bị nhiều bộ: 10 cm, 20 cm, 50 cm, 1 m, 2 m…

```
GPIO18 (TX_CLK) ─────── dây 1 ─────── GPIO21 (RX_CLK)
GPIO19 (TX_DAT) ─────── dây 2 ─────── GPIO22 (RX_DAT)
```

Hai dây đều nằm trên cùng một board nên GND đã chung, không cần dây GND.
Đổi chân trong [main/link_config.h](main/link_config.h). Tránh các chân strapping: 0, 2, 5, 12, 15.

**Chưa có dây?** Đặt `#define LINK_LOOPBACK_NO_WIRE 1` để Tx và Rx dùng chung chân. Chế độ này chỉ để kiểm tra logic, không dùng để đo theo độ dài dây.

## 2. Build và nạp

```bash
cd ~/2026.1/HTN
./run.sh DoAn_GPIO_Link
```

Hoặc chạy thủ công:

```bash
. ~/esp/esp-idf/export.sh
cd ~/2026.1/HTN/DoAn_GPIO_Link
idf.py -p /dev/ttyUSB0 flash monitor
```

## 3. Đọc kết quả

```
Hieu chuan: doc GPIO_IN = xx chu ky ...        <- giới hạn tốc độ lấy mẫu của Rx
I (..) link:   drive 0: toi da 3000 kbps       <- kết quả huấn luyện theo từng drive
I (..) link: Huan luyen xong: drive=2, toi da 4000 kbps -> chon 3500 kbps

========== PHA 1: KIEM TRA TINH CHINH XAC ==========
Da gui     : 1048583 byte
Da nhan    : 1048583 byte (thua sau khi du: 0 byte)
Byte sai   : 0 (dung noi dung, dung thu tu)
KET QUA    : PASS

[  12 s] UP | 3500 kbps (thuc 3410) drive=2 | goodput 3150 kbps | ok=... retry=...
CSV,12,UP,3500,3410,2,3150,...                   <- dòng CSV để vẽ biểu đồ
```

## 4. Demo xử lý lỗi và phục hồi

| Thao tác | Kết quả mong đợi |
|---|---|
| Rút 1 dây khi đang chạy (hoặc **giữ nút BOOT**) | `retry`/`timeout` tăng → hạ tốc độ → `LINK=DOWN`, goodput = 0 |
| Cắm lại (hoặc thả nút BOOT) | `PING co tra loi -> ket noi phuc hoi` → huấn luyện lại → `UP` |
| Sau phục hồi | `verify ... loi=0`: không mất byte, không sai byte |
| Rút dây ngắn, cắm dây dài hơn (**không reset**) | `DOWN` → PING có trả lời → huấn luyện lại → chọn tốc độ / drive khác, tự động |

## 5. Đo goodput theo độ dài dây

```bash
. ~/esp/esp-idf/export.sh
cd ~/2026.1/HTN/DoAn_GPIO_Link
# Thay dây 10 cm:
python tools/log_csv.py --label 10cm --seconds 40
# Thay dây 50 cm:
python tools/log_csv.py --label 50cm --seconds 40
# ...
```

Script tự reset board, ghi `results/<label>.csv` và thêm một dòng tổng hợp vào `results/summary.csv`. Bảng tổng hợp có: PASS/FAIL, tốc độ được chọn, drive, goodput trung bình/min/max, số lần gửi lại.
Không mở `idf.py monitor` cùng lúc, vì cả hai cùng dùng cổng serial.

## 6. Cấu trúc mã nguồn

| File | Nội dung |
|---|---|
| `main/link_config.h` | Chân, thời gian, tham số thích nghi |
| `main/gpio_link.h/.c` | Giao thức: Tx Task, Rx Task, huấn luyện, ARF, phục hồi |
| `main/main.c` | Chương trình kiểm thử: producer, consumer, in thống kê |
| `sdkconfig.defaults` | CPU 240 MHz, tick 1 ms, watchdog |
| `tools/log_csv.py` | Ghi log đo đạc |
| `tools/ve_hinh_bao_cao.py` | Vẽ toàn bộ hình trong báo cáo từ `results/` (`python3 tools/ve_hinh_bao_cao.py results docs/figures`) |
| `tools/sinh_bao_cao.js` | Sinh file Word báo cáo (`npm install docx` rồi `node tools/sinh_bao_cao.js docs/figures docs/BaoCao_BTL_GPIO_Link.docx`) |
