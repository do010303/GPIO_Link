#!/usr/bin/env python3
"""
Ghi log thống kê từ ESP32 để làm báo cáo goodput theo độ dài dây.

Cách dùng (trong terminal đã chạy get_idf / export.sh để có pyserial):
    python tools/log_csv.py --label 50cm --seconds 40
    python tools/log_csv.py --label 1m   --seconds 40

Mỗi lần chạy:
  - Reset board (huấn luyện lại từ đầu với dây hiện tại)
  - Ghi các dòng CSV vào results/<label>.csv
  - Ghi kết quả pha 1 (PASS/FAIL) và kết quả huấn luyện
  - Tính goodput trung bình ở trạng thái ổn định, thêm 1 dòng vào results/summary.csv
"""
import argparse
import csv
import os
import re
import statistics
import sys
import time

import serial

p = argparse.ArgumentParser()
p.add_argument("--port", default="/dev/ttyUSB0")
p.add_argument("--label", required=True, help="ví dụ: 10cm, 50cm, 1m")
p.add_argument("--seconds", type=int, default=40)
p.add_argument("--skip", type=int, default=5, help="bỏ qua N giây đầu ở pha 2 khi tính trung bình")
args = p.parse_args()

out_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "results")
os.makedirs(out_dir, exist_ok=True)

s = serial.Serial(args.port, 115200, timeout=0.2)
s.dtr = False
s.rts = True
time.sleep(0.1)
s.rts = False          # nhả EN -> board khởi động lại

header, rows, buf = None, [], b""
phase1, train_lines = [], []
in_phase1 = False
t_end = time.time() + args.seconds
print(f"Dang ghi {args.seconds} s cho '{args.label}' ...")

while time.time() < t_end:
    buf += s.read(4096)
    while b"\n" in buf:
        line, buf = buf.split(b"\n", 1)
        line = line.decode(errors="replace").rstrip("\r")
        if line.startswith("CSV,t_s"):
            header = line.split(",")[1:]
        elif line.startswith("CSV,"):
            rows.append(line.split(",")[1:])
        else:
            print(line)
            if "drive" in line and ("toi da" in line or "Huan luyen" in line):
                train_lines.append(line)
            if "PHA 1" in line:
                in_phase1 = True
            if in_phase1:
                phase1.append(line)
                if line.startswith("KET QUA"):
                    in_phase1 = False
s.close()

if not header or not rows:
    sys.exit("Khong nhan duoc dong CSV nao. Kiem tra cong / firmware.")

path = os.path.join(out_dir, f"{args.label}.csv")
with open(path, "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(header)
    w.writerows(rows)

idx = {k: i for i, k in enumerate(header)}
# Ổn định = trạng thái UP, sau khi pha 1 kết thúc, bỏ qua vài giây đầu
up = [r for r in rows if r[idx["state"]] == "UP"]
steady = up[args.skip:] if len(up) > args.skip else up
gp = [float(r[idx["goodput_kbps"]]) for r in steady]
last = rows[-1]
result = "PASS" if any("PASS" in l for l in phase1) else ("FAIL" if phase1 else "chua xong pha 1")

summary = {
    "label": args.label,
    "phase1": result,
    "rate_kbps": last[idx["rate_kbps"]],
    "actual_kbps": last[idx["actual_kbps"]],
    "drive": last[idx["drive"]],
    "goodput_mean_kbps": f"{statistics.mean(gp):.0f}" if gp else "",
    "goodput_min_kbps": f"{min(gp):.0f}" if gp else "",
    "goodput_max_kbps": f"{max(gp):.0f}" if gp else "",
    "frames_ok": last[idx["frames_ok"]],
    "retries": last[idx["retries"]],
    "errors": last[idx["errors"]],
    "training": " | ".join(re.sub(r"^.*?link: ", "", l) for l in train_lines),
}
sum_path = os.path.join(out_dir, "summary.csv")
new = not os.path.exists(sum_path)
with open(sum_path, "a", newline="") as f:
    w = csv.DictWriter(f, fieldnames=list(summary))
    if new:
        w.writeheader()
    w.writerow(summary)

print("\n==== TOM TAT ====")
for k, v in summary.items():
    print(f"{k:18}: {v}")
print(f"\nDa luu: {path}\nDa them vao: {sum_path}")
