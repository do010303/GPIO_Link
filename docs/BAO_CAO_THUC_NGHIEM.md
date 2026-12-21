# Báo cáo kết quả thực nghiệm

> Các ô "…" điền bằng số đo thực tế. Lấy số từ `results/summary.csv`, sinh ra bởi `tools/log_csv.py`.

## 1. Điều kiện thí nghiệm

| Mục | Giá trị |
|---|---|
| Board | ESP32-WROOM-32 DevKit, CPU 240 MHz |
| ESP-IDF | v5.5 |
| Chân | CLK: GPIO18 → GPIO21, DAT: GPIO19 ↔ GPIO22 |
| Loại dây | … (jumper Dupont đực–đực / dây đơn / dây xoắn…) |
| Chi phí đọc GPIO_IN (dòng `Hieu chuan`) | … chu kỳ = … ns |
| Chi phí ghi GPIO_OUT | … chu kỳ = … ns |

## 2. Tính chính xác (pha 1)

Gửi 1 048 583 byte giả ngẫu nhiên, cắt thành các mẩu kích thước ngẫu nhiên 1–1500 byte. Bên nhận so từng byte.

| Độ dài dây | Byte gửi | Byte nhận | Byte sai | Byte thừa | Kết quả |
|---|---|---|---|---|---|
| Loopback (không dây) | 1 048 583 | … | … | … | … |
| 10 cm | 1 048 583 | … | … | … | … |
| 50 cm | 1 048 583 | … | … | … | … |
| 1 m | 1 048 583 | … | … | … | … |
| 2 m | 1 048 583 | … | … | … | … |

Thêm một lần chạy pha 2 kéo dài ≥ 5 phút: verify … MB, lỗi = …

## 3. Huấn luyện: tốc độ tối đa theo độ dài dây và drive

| Độ dài | drive 0 | drive 1 | drive 2 | drive 3 | Cấu hình được chọn |
|---|---|---|---|---|---|
| 10 cm | … | … | … | … | … kbps, drive … |
| 50 cm | … | … | … | … | … |
| 1 m | … | … | … | … | … |
| 2 m | … | … | … | … | … |

Nhận xét: drive nào tốt nhất với dây ngắn / dài? Có hiện tượng drive mạnh lại kém hơn không (dội)?

## 4. Goodput theo độ dài dây

| Độ dài | Tốc độ bit chọn | Tốc độ thực | Goodput TB | Goodput min–max | Hiệu suất = goodput / tốc độ thực | Số lần gửi lại |
|---|---|---|---|---|---|---|
| Loopback | … | … | … | … | … % | … |
| 10 cm | … | … | … | … | … % | … |
| 50 cm | … | … | … | … | … % | … |
| 1 m | … | … | … | … | … % | … |
| 2 m | … | … | … | … | … % | … |

*(Chèn biểu đồ: trục hoành là độ dài dây, trục tung là goodput, kèm đường "tốc độ bit chọn".)*

So với goodput lý thuyết (`docs/THIET_KE.md` mục 9): …

## 5. Xử lý lỗi và phục hồi

| Kịch bản | Thời gian phát hiện | Thời gian phục hồi | Mất / sai dữ liệu |
|---|---|---|---|
| Rút dây CLK | … ms | … ms sau khi cắm lại | … |
| Rút dây DAT | … | … | … |
| Giữ nút BOOT 5 s | … | … | … |
| Thay dây 10 cm → 2 m (không reset) | ARF hạ tốc độ sau … khung | — | … |

## 6. Phân tích các yếu tố ảnh hưởng

1. **Giới hạn lấy mẫu của CPU:** đọc GPIO_IN mất … ns, nên trần lý thuyết ≈ … Mbps. Tốc độ tối đa đo được ở loopback: … Mbps.
2. **Độ dài dây:** từ … cm trở lên, tốc độ tối đa giảm còn … Nguyên nhân: …
3. **Drive:** …
4. **Overhead giao thức:** đo được … µs mỗi khung, chiếm … %.
5. **CPU cho ứng dụng (BUSY/PAUSE):** tx_busy = …, tx_pause = …

## 7. Kết luận

…
