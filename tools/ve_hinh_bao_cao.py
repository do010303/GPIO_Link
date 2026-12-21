"""Vẽ hình cho báo cáo GPIO-Link. Chạy: python3 figs.py <results_dir> <out_dir>"""
import csv, os, sys
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch, Rectangle

RES, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 10, "savefig.dpi": 200,
                     "axes.spines.top": False, "axes.spines.right": False})
BLUE, ORANGE, GREEN, GREY, RED = "#2E6FB7", "#E08A1E", "#3A9A5B", "#8A8F98", "#C8423B"
LB, LO, LG, LGR = "#DCE8F6", "#FBE7CC", "#DDF0E3", "#EEEFF1"


def box(ax, x, y, w, h, text, fc=LB, ec=BLUE, fs=9.5, bold=False):
    ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.02,rounding_size=0.08",
                                fc=fc, ec=ec, lw=1.3))
    ax.text(x + w / 2, y + h / 2, text, ha="center", va="center", fontsize=fs,
            fontweight="bold" if bold else "normal")


def arrow(ax, x1, y1, x2, y2, color="black", style="-|>", lw=1.3, text=None, tdy=0.12, both=False):
    ax.add_patch(FancyArrowPatch((x1, y1), (x2, y2), arrowstyle="<|-|>" if both else style,
                                 mutation_scale=12, color=color, lw=lw))
    if text:
        ax.text((x1 + x2) / 2, (y1 + y2) / 2 + tdy, text, ha="center", va="bottom", fontsize=8.5, color=color)


def save(fig, name):
    fig.savefig(os.path.join(OUT, name), bbox_inches="tight", facecolor="white")
    plt.close(fig)


# ---------------------------------------------------------------- 1. Sơ đồ khối hệ thống
fig, ax = plt.subplots(figsize=(9, 4.6))
ax.set_xlim(0, 12); ax.set_ylim(0, 6.2); ax.axis("off")
ax.add_patch(Rectangle((0.1, 0.1), 11.8, 6.0, fc="none", ec=GREY, lw=1, ls="--"))
ax.text(6, 5.85, "ESP32-WROOM-32 (1 bo mạch, CPU 240 MHz)", ha="center", fontsize=10, fontweight="bold", color=GREY)
ax.add_patch(Rectangle((0.3, 0.3), 4.3, 5.2, fc="#F7F9FC", ec=BLUE, lw=1.2))
ax.text(2.45, 5.2, "CORE 0 (PRO_CPU)", ha="center", fontweight="bold", color=BLUE)
ax.add_patch(Rectangle((7.4, 0.3), 4.3, 5.2, fc="#F7F9FC", ec=GREEN, lw=1.2))
ax.text(9.55, 5.2, "CORE 1 (APP_CPU)", ha="center", fontweight="bold", color=GREEN)
box(ax, 0.5, 4.0, 1.8, 0.8, "producer\n(ứng dụng)", LGR, GREY)
box(ax, 2.6, 4.0, 1.8, 0.8, "TX stream\n16 KB", LGR, GREY)
box(ax, 0.5, 1.2, 3.9, 2.3, "Tx Task\n• đóng khung, CRC32\n• bit-bang CLK/DAT\n• huấn luyện + ARF\n• ARQ, phục hồi", LB, BLUE, 9)
box(ax, 9.7, 4.0, 1.8, 0.8, "consumer\n(ứng dụng)", LGR, GREY)
box(ax, 7.6, 4.0, 1.8, 0.8, "RX stream\n16 KB", LGR, GREY)
box(ax, 7.6, 1.2, 3.9, 2.3, "Rx Task\n• ngủ chờ ngắt CLK\n• lấy mẫu theo cạnh\n• dò SYNC, kiểm CRC\n• trả ACK/NACK/BUSY", LG, GREEN, 9)
arrow(ax, 2.3, 4.4, 2.6, 4.4)
arrow(ax, 3.5, 4.0, 3.5, 3.5)
arrow(ax, 8.5, 3.5, 8.5, 4.0)
arrow(ax, 9.4, 4.4, 9.7, 4.4)
for y, l1, l2, both in [(2.8, "Dây 1: CLK (Tx → Rx)", "GPIO18 → GPIO21", False), (1.75, "Dây 2: DAT (2 chiều)", "GPIO19 ↔ GPIO22", True)]:
    ax.add_patch(Rectangle((4.4, y - 0.18), 0.3, 0.36, fc=BLUE, ec=BLUE))
    ax.add_patch(Rectangle((7.3, y - 0.18), 0.3, 0.36, fc=GREEN, ec=GREEN))
    arrow(ax, 4.7, y, 7.3, y, ORANGE, lw=2.2, both=both)
    ax.text(6.0, y + 0.42, l1, ha="center", fontsize=8.5, color=ORANGE, fontweight="bold")
    ax.text(6.0, y + 0.18, l2, ha="center", fontsize=8, color="black")
ax.text(6.0, 0.6, "dây jumper bên ngoài\n(độ dài không biết trước)", ha="center", fontsize=8, color=GREY, style="italic")
save(fig, "fig_system.png")

# ---------------------------------------------------------------- 2. Giản đồ thời gian bit (DDR)
fig, ax = plt.subplots(figsize=(9, 3.4))
bits = [1, 0, 1, 1, 0, 0, 1, 0]
T = 1.0
t, clk, dat = [], [], []
c = 0
for i, b in enumerate(bits):
    t0 = i * T
    t += [t0, t0 + T / 2, t0 + T / 2, t0 + T]
    clk += [c, c, 1 - c, 1 - c]
    c = 1 - c
dt_, dv = [], []
for i, b in enumerate(bits):
    dt_ += [i * T, (i + 1) * T]; dv += [b, b]
ax.plot(t, [v + 2.2 for v in clk], color=BLUE, lw=2)
ax.plot(dt_, [v for v in dv], color=ORANGE, lw=2, drawstyle="steps-post")
ax.text(-0.15, 2.7, "CLK", ha="right", va="center", fontweight="bold", color=BLUE)
ax.text(-0.15, 0.5, "DAT", ha="right", va="center", fontweight="bold", color=ORANGE)
for i, b in enumerate(bits):
    x = i * T + T / 2
    ax.axvline(x, color=GREY, lw=0.8, ls=":")
    ax.annotate("", xy=(x, 1.15), xytext=(x, 1.9), arrowprops=dict(arrowstyle="-|>", color=RED, lw=1))
    ax.text(i * T + T / 2, -0.45, f"b{7-i}={b}", ha="center", fontsize=8.5)
ax.annotate("", xy=(0, 3.55), xytext=(T, 3.55), arrowprops=dict(arrowstyle="<|-|>", lw=1))
ax.text(T / 2, 3.65, "T_bit", ha="center", fontsize=9)
ax.annotate("", xy=(2 * T, -0.95), xytext=(2.5 * T, -0.95), arrowprops=dict(arrowstyle="<|-|>", lw=1, color=GREEN))
ax.text(2.45 * T, -1.3, "setup = T/2", ha="right", fontsize=8.5, color=GREEN)
ax.annotate("", xy=(2.5 * T, -0.95), xytext=(3 * T, -0.95), arrowprops=dict(arrowstyle="<|-|>", lw=1, color=RED))
ax.text(2.55 * T, -1.3, "hold = T/2", ha="left", fontsize=8.5, color=RED)
ax.text(8.15, 1.55, "Rx lấy mẫu DAT\ntại mỗi cạnh CLK\n(cả lên lẫn xuống)", fontsize=8.5, color=RED, va="center")
ax.set_xlim(-0.9, 9.9); ax.set_ylim(-1.6, 4.0); ax.axis("off")
save(fig, "fig_bit_timing.png")

# ---------------------------------------------------------------- 3. Cấu trúc khung
fig, ax = plt.subplots(figsize=(9.5, 2.0))
fields = [("Preamble\nAA AA", 2, LGR, GREY), ("SYNC\n1A CF FC 1D", 4, LO, ORANGE), ("type", 1, LB, BLUE),
          ("seq", 1, LB, BLUE), ("len\n(2 B)", 2, LB, BLUE), ("payload\n0 … 1024 B", 7, LG, GREEN), ("CRC32\n(4 B)", 4, LO, RED)]
x = 0
for name, w, fc, ec in fields:
    ax.add_patch(Rectangle((x, 0.6), w, 1.0, fc=fc, ec=ec, lw=1.3))
    ax.text(x + w / 2, 1.1, name, ha="center", va="center", fontsize=8.8)
    x += w
ax.annotate("", xy=(6, 0.4), xytext=(10, 0.4), arrowprops=dict(arrowstyle="<|-|>", lw=1, color=BLUE))
ax.text(8, 0.05, "header 4 B", ha="center", fontsize=8.5, color=BLUE)
ax.annotate("", xy=(6, 1.85), xytext=(17, 1.85), arrowprops=dict(arrowstyle="<|-|>", lw=1, color=RED))
ax.text(11.5, 1.95, "phạm vi tính CRC32", ha="center", fontsize=8.5, color=RED)
ax.set_xlim(-0.2, 21.2); ax.set_ylim(-0.1, 2.3); ax.axis("off")
save(fig, "fig_frame.png")

# ---------------------------------------------------------------- 4. Một giao dịch
fig, ax = plt.subplots(figsize=(10, 3.6))
ax.set_xlim(0, 20); ax.set_ylim(-0.6, 4.4); ax.axis("off")
# CLK
ax.plot([0, 0.6, 0.6, 2.4], [3, 3, 3.6, 3.6], color=BLUE, lw=1.8)
xs, c = 2.4, 1
for i in range(14):
    ax.plot([xs, xs, xs + 0.3], [3 + 0.6 * c, 3 + 0.6 * (1 - c), 3 + 0.6 * (1 - c)], color=BLUE, lw=1.8)
    c = 1 - c; xs += 0.3
ax.plot([xs, 11.8], [3 + 0.6 * c, 3 + 0.6 * c], color=BLUE, lw=1.8)
xs = 11.8
for i in range(17):
    ax.plot([xs, xs, xs + 0.38], [3 + 0.6 * c, 3 + 0.6 * (1 - c), 3 + 0.6 * (1 - c)], color=BLUE, lw=1.8)
    c = 1 - c; xs += 0.38
ax.plot([xs, 20], [3 + 0.6 * c] * 2, color=BLUE, lw=1.8)
ax.text(-0.1, 3.3, "CLK", ha="right", va="center", fontweight="bold", color=BLUE)
# DAT owners
ax.add_patch(Rectangle((0, 1.6), 6.6, 0.6, fc=LB, ec=BLUE)); ax.text(3.3, 1.9, "Tx lái DAT: khung dữ liệu", ha="center", va="center", fontsize=8.5)
ax.add_patch(Rectangle((6.6, 1.6), 5.0, 0.6, fc="white", ec=GREY, hatch="///")); ax.text(9.1, 1.9, "không ai lái (nhả)", ha="center", va="center", fontsize=8.5, color="black", bbox=dict(fc="white", ec="none", pad=1))
ax.add_patch(Rectangle((11.6, 1.6), 6.6, 0.6, fc=LG, ec=GREEN)); ax.text(14.9, 1.9, "Rx lái DAT: start '1' + 16 bit trả lời", ha="center", va="center", fontsize=8.5)
ax.add_patch(Rectangle((18.2, 1.6), 1.8, 0.6, fc="white", ec=GREY, hatch="///"))
ax.text(-0.1, 1.9, "DAT", ha="right", va="center", fontweight="bold", color=ORANGE)
# phases
phases = [(0, 2.4, "① đánh thức\nT_WAKE = 40 µs"), (2.4, 6.6, "② khung\n(tốc độ thích nghi)"), (6.6, 11.6, "③ đổi chiều\nCLK lặng ≥ T_IDLE = 20 µs"),
          (11.6, 18.2, "④ trả lời: 16 cạnh CLK\n1,5 µs/bit (cố định)"), (18.2, 20, "⑤ cạnh 17\n+ T_GUARD")]
for a, b, txt in phases:
    ax.annotate("", xy=(a, 0.9), xytext=(b, 0.9), arrowprops=dict(arrowstyle="<|-|>", lw=0.9, color=GREY))
    ax.text((a + b) / 2, 0.05, txt, ha="center", fontsize=8)
    ax.axvline(a, ymin=0.2, ymax=0.95, color=GREY, lw=0.6, ls=":")
save(fig, "fig_transaction.png")

# ---------------------------------------------------------------- 5. Máy trạng thái
fig, ax = plt.subplots(figsize=(8.5, 3.6))
ax.set_xlim(0, 12); ax.set_ylim(-0.7, 5); ax.axis("off")
box(ax, 0.3, 2.0, 2.6, 1.1, "TRAINING", LO, ORANGE, 11, True)
box(ax, 4.9, 2.0, 2.2, 1.1, "UP", LG, GREEN, 12, True)
box(ax, 9.1, 2.0, 2.6, 1.1, "DOWN", "#F6D9D7", RED, 12, True)
arrow(ax, 2.9, 2.7, 4.9, 2.7, text="huấn luyện OK", tdy=0.1)
arrow(ax, 7.1, 2.7, 9.1, 2.7, text="8 lỗi liên tiếp\nở 250 kbps", tdy=0.1)
ax.add_patch(FancyArrowPatch((10.4, 2.0), (1.6, 2.0), connectionstyle="arc3,rad=-0.45", arrowstyle="-|>", mutation_scale=12, lw=1.3))
ax.text(6.0, -0.55, "PING (mỗi 100 ms, 250 kbps) được ACK → huấn luyện lại", ha="center", fontsize=8.5)
ax.add_patch(FancyArrowPatch((5.4, 3.1), (6.6, 3.1), connectionstyle="arc3,rad=-1.6", arrowstyle="-|>", mutation_scale=12, lw=1.2))
ax.text(6.0, 4.45, "ARF: 2 lỗi → hạ 1 mức\n300 khung đúng → thử tăng 1 mức", ha="center", fontsize=8.5)
ax.add_patch(FancyArrowPatch((1.1, 3.1), (2.1, 3.1), connectionstyle="arc3,rad=-1.6", arrowstyle="-|>", mutation_scale=12, lw=1.2))
ax.text(1.6, 4.45, "thất bại mọi cấu hình\n→ DOWN", ha="center", fontsize=8.5)
save(fig, "fig_state.png")

# ---------------------------------------------------------------- 6. Lưu đồ huấn luyện
fig, ax = plt.subplots(figsize=(6.4, 6.6))
ax.set_xlim(-1.2, 11.2); ax.set_ylim(0, 11); ax.axis("off")
steps = [(10.0, "Bắt đầu: PING khởi động (drive 2, 250 kbps)", LGR, GREY),
         (8.6, "drive d = 0 … 3", LB, BLUE),
         (7.2, "tốc độ r = 250 kbps → 8 Mbps (14 mức)", LB, BLUE),
         (5.8, "Gửi 8 khung TRAIN (512 B giả ngẫu nhiên)", LO, ORANGE),
         (4.4, "Cả 8 khung được ACK ngay lần đầu?", "#FFF6D6", ORANGE),
         (2.6, "max[d] = mức cao nhất qua được", LB, BLUE),
         (1.0, "Chọn d có max lớn nhất (hoà → drive yếu)\nTốc độ vận hành = max − 1 mức", LG, GREEN)]
for y, txt, fc, ec in steps:
    box(ax, 1.2, y - 0.45, 7.6, 0.9, txt, fc, ec, 9)
for (y1, *_), (y2, *_) in zip(steps[:-1], steps[1:]):
    arrow(ax, 5, y1 - 0.45, 5, y2 + 0.45)
ax.text(5.2, 3.4, "Sai", fontsize=8.5, color=RED)
ax.add_patch(FancyArrowPatch((8.8, 4.4), (8.8, 7.2), connectionstyle="arc3,rad=0.5", arrowstyle="-|>", mutation_scale=12, lw=1.1, color=GREEN))
ax.text(10.4, 5.8, "Đúng:\nr += 1", fontsize=8.5, color=GREEN, ha="center")
ax.add_patch(FancyArrowPatch((1.2, 2.6), (1.2, 8.6), connectionstyle="arc3,rad=-0.5", arrowstyle="-|>", mutation_scale=12, lw=1.1, color=BLUE))
ax.text(-0.95, 5.6, "d += 1", fontsize=8.5, color=BLUE, ha="center")
save(fig, "fig_training.png")

# ---------------------------------------------------------------- 7. Goodput theo thời gian
def load(lab):
    return [r for r in csv.DictReader(open(os.path.join(RES, f"{lab}.csv")))]
fig, ax = plt.subplots(figsize=(8.5, 3.6))
for lab, col, name in [("loopback", GREY, "Loopback (không dây)"), ("20cm", BLUE, "Dây 20 cm")]:
    rows = load(lab)
    ax.plot([int(r["t_s"]) for r in rows], [float(r["goodput_kbps"]) for r in rows], "-o", ms=3, color=col, label=name, lw=1.5)
ax.axhline(3000, color=ORANGE, ls="--", lw=1); ax.text(1, 3030, "tốc độ bit vận hành: 3000 kbps", color=ORANGE, fontsize=8.5)
ax.set_xlabel("Thời gian (s)"); ax.set_ylabel("Goodput (kbps)"); ax.set_ylim(0, 3300)
ax.annotate("pha 1 kết thúc:\nchờ kiểm tra 500 ms", xy=(5, 1225), xytext=(9, 700), fontsize=8.5,
            arrowprops=dict(arrowstyle="->", color=GREY))
ax.legend(loc="lower right", frameon=False); ax.grid(axis="y", alpha=0.3)
save(fig, "fig_goodput_time.png")

# ---------------------------------------------------------------- 8. Ngân sách thời gian lấy mẫu Rx
rates = [1000, 1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000]
half = [240000 / r / 2 for r in rates]   # chu kỳ CPU của T/2
fig, ax = plt.subplots(figsize=(8.5, 3.6))
cols = [GREEN if r <= 3000 else RED for r in rates]
ax.bar([str(r) for r in rates], half, color=cols, alpha=0.85)
ax.axhspan(34, 40, color=ORANGE, alpha=0.25)
ax.axhline(21.5, color=GREY, ls="--", lw=1)
ax.text(4.5, 15.0, "1 lần đọc GPIO_IN = 21,5 chu kỳ (89 ns)", ha="center", fontsize=8.5, color="black", bbox=dict(fc="white", ec=GREY, pad=2))
ax.annotate("L_rx suy ra từ thực nghiệm: 34–40 chu kỳ", xy=(6.5, 37), xytext=(6.5, 62), ha="center", fontsize=8.5, color=ORANGE, arrowprops=dict(arrowstyle="->", color=ORANGE))
for i, h in enumerate(half):
    ax.text(i, h + 1.5, f"{h:.0f}", ha="center", fontsize=8)
ax.set_xlabel("Tốc độ bit (kbps)"); ax.set_ylabel("Thời gian hold T/2 (chu kỳ CPU @240 MHz)")
ax.set_ylim(0, 130)
from matplotlib.patches import Patch
ax.legend(handles=[Patch(color=GREEN, label="qua huấn luyện"), Patch(color=RED, label="lỗi CRC (Rx không kịp)")], frameon=False)
save(fig, "fig_rx_budget.png")

# ---------------------------------------------------------------- 9. Goodput theo kích thước payload (mô hình + điểm đo)
T_OH = 1e6 / (2556e3 / 8 / 709) - (14 + 709) * 8 / 3.0   # µs overhead / khung, suy từ đo
L = list(range(32, 4097, 16))
fig, ax = plt.subplots(figsize=(8.5, 3.6))
for R, col in [(3000, BLUE), (2000, GREY)]:
    g = [8 * l / (T_OH + (14 + l) * 8 / (R / 1000)) * 1000 for l in L]
    ax.plot(L, g, color=col, lw=1.8, label=f"mô hình, {R} kbps")
ax.plot([709], [2556], "o", color=RED, ms=7, label="đo thực tế (dây 20 cm)")
for l in (1024, 4096):
    g = 8 * l / (T_OH + (14 + l) * 8 / 3.0) * 1000
    ax.plot([l], [g], "s", color=ORANGE, ms=6)
    ax.text(l, g + 60, f"{g:.0f}", ha="center", fontsize=8.5, color=ORANGE)
ax.text(709, 2556 - 230, "2556", ha="center", fontsize=8.5, color=RED)
ax.set_xlabel("Payload trung bình mỗi khung (byte)"); ax.set_ylabel("Goodput (kbps)")
ax.set_ylim(0, 3200); ax.grid(alpha=0.3); ax.legend(frameon=False, loc="lower right")
save(fig, "fig_goodput_payload.png")
print("T_OH_us", round(T_OH, 1))
print("ok")
