// Sinh báo cáo BTL GPIO-Link (.docx). Chạy: node report.js <figdir> <out.docx>
const fs = require("fs");
const path = require("path");
const D = require("docx");
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, Table, TableRow, TableCell,
  WidthType, BorderStyle, ShadingType, ImageRun, PageBreak, Footer, PageNumber, NumberFormat,
  TableOfContents, LevelFormat, VerticalAlign,
} = D;

const FIG = process.argv[2];
const OUT = process.argv[3];
const FONT = "Times New Roman";
const CONTENT_W = 9071; // A4 21 cm − lề trái 3 cm − lề phải 2 cm (DXA)

// ------------------------------------------------------------------ inline markup
// **đậm**, *nghiêng*, `code`, [[chỗ cần điền]]
function runs(text, base = {}) {
  const out = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[\[[^\]]+\]\])/g;
  let last = 0, m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(new TextRun({ text: text.slice(last, m.index), ...base }));
    const t = m[0];
    if (t.startsWith("**")) out.push(new TextRun({ text: t.slice(2, -2), bold: true, ...base }));
    else if (t.startsWith("[[")) out.push(new TextRun({ text: "[" + t.slice(2, -2) + "]", highlight: "yellow", ...base }));
    else if (t.startsWith("`")) out.push(new TextRun({ text: t.slice(1, -1), font: "Consolas", size: 22, ...base }));
    else out.push(new TextRun({ text: t.slice(1, -1), italics: true, ...base }));
    last = m.index + t.length;
  }
  if (last < text.length) out.push(new TextRun({ text: text.slice(last), ...base }));
  return out;
}

const P = (text, opt = {}) => new Paragraph({
  children: runs(text), alignment: AlignmentType.JUSTIFIED,
  indent: opt.noIndent ? undefined : { firstLine: 567 }, spacing: { before: 0, after: 120, line: 360 }, widowControl: true, ...opt.p,
});
const B = (text, level = 0) => new Paragraph({
  children: runs(text), numbering: { reference: "bullets", level }, alignment: AlignmentType.JUSTIFIED,
  spacing: { after: 80, line: 360 },
});
const N = (text, ref = "num1") => new Paragraph({
  children: runs(text), numbering: { reference: ref, level: 0 }, alignment: AlignmentType.JUSTIFIED,
  spacing: { after: 80, line: 360 },
});
const H1 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(t)], pageBreakBefore: true, alignment: AlignmentType.CENTER });
const H1n = (t) => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(t)], pageBreakBefore: true, alignment: AlignmentType.CENTER });
const H2 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(t)] });
const H3 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun(t)] });
const H4 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_4, children: [new TextRun(t)] });
const CODE = (lines) => lines.map((l, i) => new Paragraph({
  children: [new TextRun({ text: l || " ", font: "Consolas", size: 19 })],
  shading: { type: ShadingType.CLEAR, fill: "F3F4F6", color: "auto" },
  spacing: { after: 0, line: 240 }, indent: { left: 284, right: 284 }, keepLines: true, keepNext: i < lines.length - 1,
  border: i === 0 ? { top: { style: BorderStyle.SINGLE, size: 4, color: "BFC4CC", space: 2 } }
    : i === lines.length - 1 ? { bottom: { style: BorderStyle.SINGLE, size: 4, color: "BFC4CC", space: 2 } } : undefined,
}));
const SPACER = () => new Paragraph({ children: [], spacing: { after: 60 } });

// ------------------------------------------------------------------ hình & bảng
const figList = [], tabList = [];
function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), data: b };
}
function FIGURE(file, num, caption, widthPx = 580) {
  const { w, h, data } = pngSize(path.join(FIG, file));
  const ww = Math.min(widthPx, 600);
  figList.push(`Hình ${num}. ${caption}`);
  return [
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 200, after: 80 }, keepNext: true,
      children: [new ImageRun({ type: "png", data, transformation: { width: ww, height: Math.round(ww * h / w) },
        altText: { title: caption, description: caption, name: file } })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 280 },
      children: [new TextRun({ text: `Hình ${num}. `, bold: true, size: 24 }), new TextRun({ text: caption, italics: true, size: 24 })] }),
  ];
}
const border = { style: BorderStyle.SINGLE, size: 4, color: "8A8F98" };
const borders = { top: border, bottom: border, left: border, right: border };
function TABLE(num, caption, header, rows, widths) {
  const sum = widths.reduce((a, b) => a + b, 0);
  const w = widths.map((x) => Math.round(x * CONTENT_W / sum));
  w[w.length - 1] += CONTENT_W - w.reduce((a, b) => a + b, 0);
  if (num) tabList.push(`Bảng ${num}. ${caption}`);
  let last = false;
  const cell = (text, i, head) => new TableCell({
    borders, width: { size: w[i], type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER,
    shading: head ? { fill: "DCE8F6", type: ShadingType.CLEAR, color: "auto" } : undefined,
    margins: { top: 50, bottom: 50, left: 90, right: 90 },
    children: String(text).split("\n").map((line) => new Paragraph({
      children: runs(line, { size: 22, bold: head || undefined }), spacing: { after: 0, line: 264 },
      alignment: head ? AlignmentType.CENTER : AlignmentType.LEFT, keepNext: !last,
    })),
  });
  const out = [];
  if (num) out.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 160, after: 80 }, keepNext: true,
    children: [new TextRun({ text: `Bảng ${num}. `, bold: true, size: 24 }), new TextRun({ text: caption, italics: true, size: 24 })] }));
  out.push(new Table({
    width: { size: CONTENT_W, type: WidthType.DXA }, columnWidths: w,
    rows: [new TableRow({ tableHeader: true, cantSplit: true, children: header.map((h, i) => cell(h, i, true)) }),
      ...rows.map((r, ri) => { last = ri === rows.length - 1 && rows.length > 0;
        const row = new TableRow({ cantSplit: true, children: r.map((c, i) => cell(c, i, false)) }); last = false; return row; })],
  }));
  out.push(new Paragraph({ children: [], spacing: { after: 160 } }));
  return out;
}

// ================================================================== NỘI DUNG
const TITLE = "THIẾT KẾ GIAO THỨC TRUYỀN THÔNG NỐI TIẾP ĐỒNG BỘ HAI DÂY BẰNG GPIO TRÊN ESP32, CÓ KHẢ NĂNG TỰ THÍCH NGHI TỐC ĐỘ VÀ TỰ PHỤC HỒI KẾT NỐI";

// ---------------- Trang bìa
const cover = [
  new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "ĐẠI HỌC BÁCH KHOA HÀ NỘI", bold: true, size: 28 })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "TRƯỜNG ĐIỆN – ĐIỆN TỬ", bold: true, size: 28 })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 1200 }, children: [new TextRun({ text: "──────── ✦ ────────", size: 24 })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200 }, children: [new TextRun({ text: "BÁO CÁO BÀI TẬP LỚN", bold: true, size: 40 })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 800 }, children: [new TextRun({ text: "HỌC PHẦN: HỆ THỐNG NHÚNG", bold: true, size: 30 })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 120 }, children: [new TextRun({ text: "Đề tài:", italics: true, size: 28 })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 1200, line: 360 }, children: [new TextRun({ text: TITLE, bold: true, size: 30, color: "1F4E8C" })] }),
  ...TABLE(null, null, ["Thông tin", "Nội dung"], [
    ["Giảng viên hướng dẫn", "[[Họ tên giảng viên]]"],
    ["Mã lớp", "[[Mã lớp học phần]]"],
    ["Nhóm", "[[Số thứ tự nhóm]]"],
    ["Thành viên", "[[Họ tên 1 – MSSV]]\n[[Họ tên 2 – MSSV]]\n[[Họ tên 3 – MSSV]]\n[[Họ tên 4 – MSSV]]"],
  ], [3, 6]),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 1400 }, children: [new TextRun({ text: "Hà Nội, tháng 12 năm 2026", italics: true, size: 26 })] }),
];

// ---------------- Phần đầu
const front = [];
front.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [new TextRun({ text: "MỤC LỤC", bold: true, size: 30 })] }));
front.push(new TableOfContents("Mục lục", { hyperlink: true, headingStyleRange: "1-3" }));
front.push(new Paragraph({ children: [new TextRun({ text: "(Nếu mục lục trống: trong Word bấm chuột phải vào đây → Update Field, hoặc Ctrl+A rồi F9.)", italics: true, size: 20, color: "8A8F98" })] }));

// danh mục hình/bảng được điền sau khi dựng thân bài (xem cuối file)
const listsPlaceholderIndex = front.length;

const abbrev = [
  ["ACK / NACK", "Acknowledgement / Negative Acknowledgement – xác nhận nhận đúng / nhận sai"],
  ["APB", "Advanced Peripheral Bus – bus ngoại vi của ESP32 (80 MHz)"],
  ["ARF", "Auto Rate Fallback – thuật toán tự hạ/tăng tốc độ của IEEE 802.11"],
  ["ARQ", "Automatic Repeat reQuest – tự động yêu cầu truyền lại"],
  ["CCOUNT", "Thanh ghi đếm chu kỳ CPU của lõi Xtensa"],
  ["CRC32", "Cyclic Redundancy Check 32 bit – mã kiểm tra dư vòng"],
  ["DDR", "Double Data Rate – truyền dữ liệu ở cả hai cạnh xung nhịp"],
  ["GPIO", "General-Purpose Input/Output – chân vào/ra đa dụng"],
  ["IRAM", "Instruction RAM – vùng RAM chứa mã lệnh, không phụ thuộc cache flash"],
  ["ISR", "Interrupt Service Routine – trình phục vụ ngắt"],
  ["NRZ", "Non-Return-to-Zero – mã hoá bit theo mức điện áp"],
  ["SYNC / ASM", "Từ đồng bộ khung (Attached Sync Marker của CCSDS)"],
  ["W1TS / W1TC", "Write-1-to-Set / Write-1-to-Clear – thanh ghi đặt/xoá bit GPIO nguyên tử"],
];

const plan = [
  ["1", "Tìm hiểu đề bài, khảo sát UART/SPI/I2C, 1-Wire, các nghiên cứu liên quan", "[[tuần …]]", "Hướng thiết kế: đồng bộ 2 dây CLK + DAT"],
  ["2", "Thiết kế giao thức: biểu diễn bit, khung, đổi chiều, ACK", "[[tuần …]]", "Tài liệu thiết kế (Chương 3)"],
  ["3", "Hiện thực Tx/Rx bit-bang, kiểm tra ở chế độ loopback", "[[tuần …]]", "Truyền đúng 1 MB, PASS"],
  ["4", "Hiện thực ARQ, huấn luyện kênh, ARF, phục hồi kết nối", "[[tuần …]]", "Tự chọn cấu hình, tự phục hồi"],
  ["5", "Thực nghiệm trên board, gỡ lỗi (lỗi khung đầu tiên)", "[[tuần …]]", "Số đo dây 20 cm, loopback"],
  ["6", "Đo theo nhiều độ dài dây, tối ưu goodput", "[[tuần …]]", "Bảng/biểu đồ goodput theo độ dài"],
  ["7", "Viết báo cáo, chuẩn bị demo và vấn đáp", "[[tuần …]]", "Báo cáo, slide, kịch bản demo"],
];

const roles = [
  ["[[Họ tên 1]]", "Phía Tx: `tx_burst`, `tx_transaction`, `send_frame` (gpio_link.c)", "Chương 2; mục 3.3–3.5", "[[..]]%"],
  ["[[Họ tên 2]]", "Phía Rx: `rx_wait_edge`, `rx_frame`, `rx_respond`, ISR đánh thức", "Mục 3.6–3.7, 3.10", "[[..]]%"],
  ["[[Họ tên 3]]", "Thích nghi & phục hồi: `train`, ARF và máy trạng thái trong `tx_task`", "Mục 3.8–3.9; Chương 5", "[[..]]%"],
  ["[[Họ tên 4]]", "Kiểm thử & đo đạc: `main.c`, `tools/log_csv.py`, vẽ hình", "Chương 1, Chương 4", "[[..]]%"],
  ["**Tổng**", "", "", "**100%**"],
];

const meetings = [
  ["1", "[[ngày]]", "Phân tích đề, chọn hướng đồng bộ CLK + DAT", "[[quyết định / người phụ trách]]"],
  ["2", "[[ngày]]", "Duyệt thiết kế khung và cơ chế đổi chiều DAT", "[[…]]"],
  ["3", "[[ngày]]", "Rà soát code Tx/Rx, kết quả loopback", "[[…]]"],
  ["4", "[[ngày]]", "Kết quả đo trên board, sửa lỗi khung đầu tiên", "[[…]]"],
  ["5", "[[ngày]]", "Chốt số liệu, phân công viết báo cáo và vấn đáp", "[[…]]"],
];

function frontSections() {
  const arr = [];
  arr.push(new Paragraph({ alignment: AlignmentType.CENTER, pageBreakBefore: true, spacing: { after: 240 }, children: [new TextRun({ text: "DANH MỤC HÌNH VẼ", bold: true, size: 30 })] }));
  figList.forEach((f) => arr.push(new Paragraph({ children: runs(f), spacing: { after: 100, line: 300 }, indent: { left: 1134, hanging: 1134 } })));
  arr.push(new Paragraph({ alignment: AlignmentType.CENTER, pageBreakBefore: true, spacing: { after: 240 }, children: [new TextRun({ text: "DANH MỤC BẢNG BIỂU", bold: true, size: 30 })] }));
  tabList.forEach((t) => arr.push(new Paragraph({ children: runs(t), spacing: { after: 100, line: 300 }, indent: { left: 1134, hanging: 1134 } })));
  arr.push(new Paragraph({ alignment: AlignmentType.CENTER, pageBreakBefore: true, spacing: { after: 240 }, children: [new TextRun({ text: "DANH MỤC TỪ VIẾT TẮT", bold: true, size: 30 })] }));
  arr.push(...TABLE(null, null, ["Viết tắt", "Ý nghĩa"], abbrev, [2, 7]));
  arr.push(new Paragraph({ alignment: AlignmentType.CENTER, pageBreakBefore: true, spacing: { after: 240 }, children: [new TextRun({ text: "KẾ HOẠCH THỰC HIỆN", bold: true, size: 30 })] }));
  arr.push(...TABLE(null, null, ["Giai đoạn", "Nội dung công việc", "Thời gian", "Kết quả"], plan, [1.1, 4.5, 1.4, 3]));
  arr.push(new Paragraph({ alignment: AlignmentType.CENTER, pageBreakBefore: true, spacing: { after: 240 }, children: [new TextRun({ text: "PHÂN CÔNG NHIỆM VỤ", bold: true, size: 30 })] }));
  arr.push(P("Bảng dưới đây ghi rõ phần mã nguồn và phần báo cáo mà từng thành viên chịu trách nhiệm, phục vụ vấn đáp. Mức đóng góp do cả nhóm thống nhất, tổng bằng 100%."));
  arr.push(...TABLE(null, null, ["Thành viên", "Phần mã nguồn phụ trách", "Phần báo cáo", "Đóng góp"], roles, [2, 4.2, 2.4, 1.2]));
  arr.push(new Paragraph({ alignment: AlignmentType.CENTER, pageBreakBefore: true, spacing: { after: 240 }, children: [new TextRun({ text: "MEETING NOTE", bold: true, size: 30 })] }));
  arr.push(...TABLE(null, null, ["Buổi", "Ngày", "Nội dung chính", "Quyết định / phân công"], meetings, [0.8, 1.4, 4, 3.4]));
  return arr;
}

// ---------------- CHƯƠNG 1
const ch1 = [
  H1("CHƯƠNG 1. GIỚI THIỆU CHUNG"),
  H2("1.1 Tổng quan về đề tài"),
  H3("1.1.1 Bối cảnh và vấn đề nghiên cứu"),
  P("Trong các hệ thống nhúng, việc trao đổi dữ liệu giữa các khối xử lý thường dựa vào các ngoại vi truyền thông chuyên dụng như UART, SPI hay I2C. Các ngoại vi này che giấu toàn bộ chi tiết ở mức tín hiệu: người lập trình chỉ cấu hình tốc độ và đọc/ghi byte. Khi không được dùng các ngoại vi đó, nhóm phải tự giải quyết những câu hỏi nền tảng của truyền thông số: biểu diễn bit 0/1 thế nào, bên nhận biết lúc nào lấy mẫu ra sao, xác định ranh giới khung, phát hiện lỗi và truyền lại, và làm sao để liên kết vẫn chạy khi đặc tính dây dẫn thay đổi."),
  P("Đề bài đặt ra một tình huống cụ thể: hai task chạy trên hai nhân CPU của cùng một vi điều khiển ESP32 phải trao đổi dữ liệu **chỉ qua các chân GPIO nối bằng dây dẫn bên ngoài**, tối đa 2 dây tín hiệu, không dùng ngoại vi truyền thông và không thêm linh kiện. Độ dài dây không được biết trước, nên hệ thống phải **tự đánh giá kênh truyền** và chọn cấu hình phù hợp. Đây là một bài toán thu nhỏ nhưng đầy đủ của thiết kế tầng vật lý và tầng liên kết dữ liệu."),
  H3("1.1.2 Mục tiêu và phạm vi nghiên cứu"),
  P("Mục tiêu của đề tài:"),
  B("**Thông lượng cao (high throughput):** tối đa hoá goodput, tức lượng dữ liệu hữu ích được giao đúng cho ứng dụng trong một đơn vị thời gian, đồng thời bảo đảm toàn vẹn dữ liệu."),
  B("**Thích nghi kênh truyền (channel adaptability):** tự đánh giá điều kiện đường truyền, đặc biệt là độ dài dây, và chọn cấu hình truyền thông phù hợp mà không cần người dùng can thiệp."),
  B("**Tin cậy và tự phục hồi:** phát hiện truyền nhận thất bại, xử lý timeout, và tự hoạt động trở lại khi kết nối được khôi phục."),
  P("Phạm vi: một bo mạch ESP32-WROOM-32, lập trình trên ESP-IDF v5.5 với FreeRTOS; hai dây jumper nối giữa các chân GPIO của chính bo mạch đó; truyền một chiều dữ liệu ứng dụng từ Tx Task sang Rx Task, kèm kênh phản hồi ngược chiều để xác nhận."),
  H2("1.2 Nhiệm vụ cụ thể"),
  ...TABLE("1.1", "Ràng buộc và yêu cầu của đề bài, cùng cách đề tài đáp ứng",
    ["Ràng buộc / yêu cầu", "Cách đáp ứng trong đề tài"], [
      ["01 bo ESP32-WROOM-32, ESP-IDF", "ESP-IDF v5.5.5, CPU 240 MHz"],
      ["Có Tx Task và Rx Task", "`link_tx` ghim vào core 0, `link_rx` ghim vào core 1"],
      ["Tối đa 02 dây tín hiệu", "Dây CLK (GPIO18 → GPIO21) và dây DAT hai chiều (GPIO19 ↔ GPIO22)"],
      ["Không dùng UART/SPI/I2C/I2S", "Bit-bang: CPU đọc/ghi trực tiếp thanh ghi GPIO. UART0 chỉ dùng in log ra máy tính, không tham gia liên kết"],
      ["Không thêm IC/linh kiện", "Chỉ dùng điện trở kéo xuống có sẵn trong chip"],
      ["Tự thiết kế biểu diễn, đồng bộ, lấy mẫu", "Đồng hồ riêng kiểu DDR, lấy mẫu theo cạnh, từ đồng bộ 32 bit (Chương 3)"],
      ["Đúng nội dung, kích thước, thứ tự", "CRC32 + Stop-and-Wait ARQ có số thứ tự; kiểm thử so từng byte của 1 MB"],
      ["Phân tích giới hạn, tối đa goodput", "Đo chi phí đọc/ghi GPIO, mô hình overhead, phân tích ở mục 4.2.2"],
      ["Thích nghi không biết trước độ dài dây", "Huấn luyện kênh (tốc độ × độ mạnh dòng ra) + ARF khi chạy"],
      ["Phát hiện lỗi, timeout, phục hồi", "Timeout ở mọi bước chờ; trạng thái DOWN, PING định kỳ, huấn luyện lại"],
    ], [3.2, 5.8]),
  H2("1.3 Cấu trúc báo cáo"),
  B("**Chương 1 – Giới thiệu chung:** bối cảnh, mục tiêu, nhiệm vụ."),
  B("**Chương 2 – Cơ sở lý thuyết:** truyền thông nối tiếp, mã hoá bit, GPIO và đa nhân trên ESP32, đặc tính đường dây, phát hiện lỗi và thích nghi tốc độ."),
  B("**Chương 3 – Thiết kế hệ thống:** mô hình hệ thống, giao thức, cơ chế thích nghi, xử lý lỗi, thời gian thực và cấu trúc mã nguồn."),
  B("**Chương 4 – Kết quả thực nghiệm:** kịch bản, số đo tính chính xác và goodput, phân tích các yếu tố giới hạn."),
  B("**Chương 5 – Kết luận và hướng phát triển.**"),
];

// ---------------- CHƯƠNG 2
const ch2 = [
  H1("CHƯƠNG 2. CƠ SỞ LÝ THUYẾT"),
  H2("2.1 Truyền thông nối tiếp"),
  H3("2.1.1 Đồng bộ và bất đồng bộ"),
  P("Truyền thông nối tiếp gửi từng bit lần lượt trên một đường dây. Vấn đề trung tâm là **bên nhận phải biết khi nào lấy mẫu** để đọc đúng từng bit. Có hai cách tiếp cận:"),
  B("**Bất đồng bộ (asynchronous):** không có dây xung nhịp. Hai bên thoả thuận trước tốc độ (baud rate), bên nhận đồng bộ lại ở đầu mỗi khung nhờ start bit rồi đếm thời gian để lấy mẫu giữa mỗi bit. Ví dụ: UART. Sai lệch tần số giữa hai bên tích luỹ dọc theo khung, nên khung phải ngắn và bên nhận thường phải lấy mẫu dư (oversampling, ví dụ 16 lần) để chọn đúng điểm giữa bit."),
  B("**Đồng bộ (synchronous):** có một dây xung nhịp (clock) do một bên tạo ra; bên nhận lấy mẫu dữ liệu tại cạnh của xung nhịp. Ví dụ: SPI, I2C. Bên nhận không cần biết trước tốc độ và không bị ảnh hưởng bởi sai lệch tần số."),
  H3("2.1.2 So sánh UART, SPI và I2C"),
  ...TABLE("2.1", "So sánh ba giao thức nối tiếp phổ biến",
    ["Tiêu chí", "UART", "SPI", "I2C"], [
      ["Số dây", "2 (TX, RX)", "3 + n (SCK, MOSI, MISO, CS)", "2 (SCL, SDA)"],
      ["Đồng bộ", "Bất đồng bộ", "Đồng bộ (SCK)", "Đồng bộ (SCL)"],
      ["Biểu diễn bit", "Mức điện áp (NRZ)", "Mức điện áp (NRZ)", "Mức điện áp (NRZ)"],
      ["Thời điểm lấy mẫu", "Giữa bit, đếm từ start bit", "Một cạnh SCK (theo CPOL/CPHA)", "Khi SCL ở mức HIGH"],
      ["Thứ tự bit", "LSB trước", "Thường MSB trước", "MSB trước"],
      ["Mạch ngõ ra", "Push-pull", "Push-pull", "Open-drain + điện trở kéo lên"],
      ["Xác nhận", "Không (chỉ parity)", "Không", "ACK/NACK sau mỗi byte"],
      ["Chọn thiết bị", "Không (1–1)", "Dây CS riêng", "Địa chỉ trong khung"],
    ], [2, 2.2, 2.6, 2.6]),
  P("Đề tài kế thừa ý tưởng **đồng hồ riêng** của SPI/I2C để bên nhận không cần biết tốc độ, và ý tưởng **bên nhận trả lời ngay trên dây dữ liệu** (giống bit ACK thứ 9 của I2C) để có kênh phản hồi mà không tốn thêm dây."),
  H3("2.1.3 Mã hoá bit khi không có dây xung nhịp"),
  P("Khi chỉ có một dây dữ liệu, xung nhịp phải được nhúng vào chính tín hiệu. Các cách phổ biến: NRZ kèm start bit (UART); NRZ/NRZI kèm nhồi bit (CAN, USB) để bảo đảm có cạnh định kỳ; mã hoá theo độ rộng xung (1-Wire, DHT11, WS2812); mã Manchester (Ethernet 10BASE-T) luôn có chuyển mức ở giữa bit. Các cách này đều đổi lấy khả năng tự đồng bộ bằng hiệu suất băng thông thấp hơn hoặc logic phức tạp hơn. Vì đề bài cho phép 2 dây, đề tài chọn dành một dây cho xung nhịp: dữ liệu được biểu diễn đơn giản nhất (NRZ) mà không cần nhồi bit hay mã hoá đường truyền."),
  H3("2.1.4 Truyền ở cả hai cạnh xung nhịp (DDR)"),
  P("Với cách truyền thông thường, mỗi chu kỳ xung nhịp (một cạnh lên và một cạnh xuống) mang 1 bit. Kỹ thuật **Double Data Rate** dùng cả hai cạnh, mỗi cạnh mang 1 bit, nên tốc độ dữ liệu gấp đôi với cùng tần số đổi mức trên dây. DDR được dùng trong bộ nhớ DDR SDRAM và trong chế độ HDR-DDR của chuẩn MIPI I3C (bus hai dây kế thừa I2C) [10]. Với bit-bang, lợi ích còn lớn hơn: mỗi bit chỉ tốn **một** lần ghi thanh ghi để đổi mức CLK thay vì hai."),
  H2("2.2 Vi điều khiển ESP32 và kỹ thuật bit-bang"),
  H3("2.2.1 Tổng quan ESP32-WROOM-32"),
  P("ESP32 có hai lõi Xtensa LX6 (PRO_CPU – core 0 và APP_CPU – core 1) chạy tới 240 MHz, 520 KB SRAM, 34 chân GPIO. Mỗi lõi có thanh ghi đếm chu kỳ `CCOUNT` tăng 1 sau mỗi chu kỳ CPU, cho phép đo và tạo trễ với độ phân giải 1/240 MHz ≈ 4,17 ns [1]."),
  H3("2.2.2 Khối GPIO và các thanh ghi điều khiển"),
  P("Các chân GPIO được nối với ngoại vi qua **IO MUX** và **GPIO Matrix**. Khi dùng như GPIO thuần, phần mềm điều khiển trực tiếp qua các thanh ghi [1]:"),
  B("`GPIO_OUT_W1TS_REG` / `GPIO_OUT_W1TC_REG`: ghi bit 1 vào vị trí tương ứng để **đặt** / **xoá** mức ra của chân, không ảnh hưởng chân khác (thao tác nguyên tử, không cần đọc–sửa–ghi)."),
  B("`GPIO_ENABLE_W1TS_REG` / `GPIO_ENABLE_W1TC_REG`: bật / tắt bộ đệm ngõ ra. Tắt ngõ ra đưa chân về trạng thái trở kháng cao, dùng để **nhả** đường dây khi đổi chiều truyền."),
  B("`GPIO_IN_REG`: đọc mức logic hiện tại của **tất cả** các chân 0–31 trong **một lần đọc**. Đây là tính chất then chốt: bên nhận đọc được CLK và DAT tại cùng một thời điểm."),
  P("Các thanh ghi GPIO nằm trên bus ngoại vi APB (80 MHz), nên mỗi lần truy cập tốn nhiều chu kỳ CPU hơn một lệnh thông thường. Chi phí này là **giới hạn cứng của kỹ thuật bit-bang** và được đo trực tiếp ở mục 4.2.1."),
  H3("2.2.3 Độ mạnh dòng ra (drive strength)"),
  P("Mỗi chân GPIO của ESP32 có thể cấu hình 4 mức dòng ra, từ mức 0 (yếu nhất, khoảng 5 mA) đến mức 3 (mạnh nhất, khoảng 40 mA); mặc định là mức 2 [1][2]. Dòng ra mạnh giúp nạp/xả điện dung của dây nhanh hơn, cạnh tín hiệu dốc hơn; nhưng trên dây dài, cạnh quá dốc lại gây dội (ringing) mạnh hơn. Vì vậy độ mạnh dòng ra là một tham số đáng để **thích nghi** theo dây, bên cạnh tốc độ bit."),
  H3("2.2.4 Bit-bang"),
  P("Bit-bang là kỹ thuật dùng phần mềm điều khiển trực tiếp từng mức tín hiệu trên chân GPIO để mô phỏng một giao thức truyền thông, thay cho ngoại vi phần cứng. Ưu điểm là hoàn toàn chủ động về giao thức; nhược điểm là tốc độ bị giới hạn bởi tốc độ CPU truy cập GPIO, và thời gian phải chính xác tuyệt đối: chỉ một ngắt xen vào cũng có thể làm sai lệch nhiều bit ở tốc độ MHz."),
  H2("2.3 FreeRTOS đa nhân trên ESP32"),
  B("**Ghim task vào nhân:** `xTaskCreatePinnedToCore` cho phép đặt Tx Task trên core 0 và Rx Task trên core 1, để hai bên chạy song song thật sự [2]."),
  B("**Vùng găng (critical section):** `portENTER_CRITICAL` tắt ngắt trên nhân hiện tại và giữ một spinlock. Trong vùng găng, không có ngắt tick hay chuyển task nào chen vào, nên vòng lặp bit-bang có thời gian xác định."),
  B("**Ngắt GPIO và thông báo task:** Rx Task ngủ chờ (`ulTaskNotifyTake`) để không tốn CPU khi rảnh; ISR của cạnh CLK đánh thức nó bằng `vTaskNotifyGiveFromISR`."),
  B("**Stream buffer:** hàng đợi byte giữa task ứng dụng và task liên kết trên cùng một nhân, tạo giao diện luồng byte `link_send()` / `link_recv()`."),
  B("**IRAM_ATTR:** đặt hàm vào IRAM để không bị trễ do cache flash bị trượt (cache miss) khi đang truyền."),
  H2("2.4 Đặc tính vật lý của đường dây"),
  P("Ở tần số thấp, dây dẫn có thể coi là lý tưởng. Khi dây dài ra hoặc cạnh tín hiệu dốc hơn, các hiệu ứng sau trở nên đáng kể [11]:"),
  B("**Điện dung:** cỡ 50–100 pF/m với dây jumper. Kết hợp với trở kháng ngõ ra tạo hằng số thời gian RC, làm cạnh lên/xuống chậm đi."),
  B("**Trễ lan truyền:** khoảng 5 ns/m, nhỏ so với thời gian bit ở tốc độ của đề tài."),
  B("**Phản xạ và dội (ringing):** dây không có trở kết cuối, ngõ vào có trở kháng cao, nên tín hiệu phản xạ gần như toàn phần tại đầu thu. Dao động tắt dần sau vài vòng đi–về có thể vượt ngưỡng logic, tạo **cạnh giả**."),
  B("**Xuyên âm (crosstalk):** hai dây đi song song ghép điện dung và điện cảm với nhau; cạnh của dây này có thể gây xung nhiễu trên dây kia."),
  P("Với thiết kế DDR, mỗi cạnh CLK là một bit, nên **một cạnh giả trên CLK là một bit thừa**. Đây là cơ chế lỗi chính khi dây dài và là lý do giao thức phải có khả năng phát hiện lệch bit (mục 3.7)."),
  H2("2.5 Phát hiện lỗi và truyền lại"),
  H3("2.5.1 CRC32"),
  P("Mã kiểm tra dư vòng (CRC) coi khối dữ liệu như một đa thức và lấy phần dư khi chia cho một đa thức sinh [12]. CRC32 (đa thức 0x04C11DB7, dùng trong Ethernet) phát hiện mọi lỗi chùm dài tới 32 bit và xác suất bỏ sót một khung hỏng ngẫu nhiên khoảng 2⁻³² ≈ 2,3·10⁻¹⁰. ESP32 có sẵn hàm `esp_rom_crc32_le` trong ROM."),
  H3("2.5.2 Stop-and-Wait ARQ"),
  P("Bên phát gửi một khung rồi chờ xác nhận. Nhận ACK thì gửi khung tiếp theo; nhận NACK hoặc hết thời gian chờ thì gửi lại. Mỗi khung mang **số thứ tự**: nếu ACK bị mất, bên phát gửi lại khung cũ, bên nhận nhận ra số thứ tự trùng thì xác nhận lại nhưng **không giao dữ liệu lần thứ hai**. Vì chỉ có một khung chưa được xác nhận tại mỗi thời điểm, thứ tự dữ liệu được bảo toàn tự nhiên [7]."),
  H3("2.5.3 Từ đồng bộ khung"),
  P("Bên nhận cần xác định chính xác bit đầu tiên của khung. Cách làm chuẩn là đặt một **từ đồng bộ** có tính tự tương quan thấp ở đầu khung; bên nhận dịch từng bit vào thanh ghi và so khớp. Đề tài dùng từ đồng bộ `0x1ACFFC1D` – Attached Sync Marker của chuẩn CCSDS cho đường truyền vệ tinh [4], được chọn vì đỉnh tự tương quan rất nhọn."),
  H2("2.6 Thích nghi tốc độ theo kênh truyền"),
  B("**Huấn luyện liên kết (link training):** trước khi truyền dữ liệu, hai bên gửi các chuỗi thử để đánh giá chất lượng kênh rồi chọn tham số. PCI Express dùng cách này để chọn tham số cân bằng và tốc độ sao cho tỉ lệ lỗi bit đủ thấp."),
  B("**Auto Rate Fallback (ARF):** thuật toán của Kamerman và Monteban cho card WaveLAN-II (IEEE 802.11) [5]. Bên phát hạ tốc độ sau một số lần truyền thất bại liên tiếp và thử tăng tốc độ sau một số lần thành công liên tiếp. Điểm yếu đã biết: trên kênh ổn định, ARF vẫn định kỳ thử tốc độ cao hơn và thất bại; biến thể AARF [6] khắc phục bằng cách tăng dần ngưỡng thử."),
];

// ---------------- CHƯƠNG 3
const ch3 = [
  H1("CHƯƠNG 3. THIẾT KẾ HỆ THỐNG"),
  H2("3.1 Mô hình hệ thống"),
  P("Hình 3.1 thể hiện kiến trúc tổng thể. Tx Task chạy trên core 0, Rx Task chạy trên core 1. Hai task **chỉ trao đổi dữ liệu qua hai dây**: không dùng bộ nhớ chung để chuyển dữ liệu hay báo ACK. Phía trên, ứng dụng chỉ thấy một luồng byte tin cậy: producer gọi `link_send()`, consumer gọi `link_recv()`; hai stream buffer 16 KB là giao diện giữa task ứng dụng và task liên kết trên cùng một nhân."),
  ...FIGURE("fig_system.png", "3.1", "Sơ đồ khối hệ thống"),
  H2("3.2 Công cụ sử dụng"),
  ...TABLE("3.1", "Phần cứng và phần mềm sử dụng",
    ["Thành phần", "Mô tả"], [
      ["Bo mạch", "ESP32-WROOM-32 DevKit, chip revision v3.1, flash 4 MB, CPU 240 MHz"],
      ["Dây dẫn", "Dây jumper Dupont thông thường cắm trực tiếp vào header của bo"],
      ["Phần mềm nhúng", "ESP-IDF v5.5.5, FreeRTOS SMP, trình biên dịch tối ưu tốc độ (`-O2`)"],
      ["Công cụ đo", "`tools/log_csv.py` (Python + pyserial): reset bo, ghi CSV, tính goodput trung bình"],
      ["Vẽ hình", "`tools/ve_hinh_bao_cao.py` (Python + matplotlib), toàn bộ hình trong báo cáo do nhóm tự vẽ"],
    ], [2.2, 6.8]),
  H2("3.3 Chức năng của hai dây"),
  ...TABLE("3.2", "Phân công chức năng hai dây tín hiệu",
    ["Dây", "Chân", "Chiều", "Chức năng"], [
      ["CLK", "GPIO18 → GPIO21", "Tx → Rx", "Xung nhịp: Tx đảo mức sau mỗi bit (DDR); cạnh đánh thức Rx; cấp nhịp cho pha trả lời"],
      ["DAT", "GPIO19 ↔ GPIO22", "Hai chiều (bán song công)", "Tx gửi khung dữ liệu, sau đó đổi chiều để Rx gửi ACK/NACK/BUSY về"],
    ], [1, 2.2, 2, 4.8]),
  P("Lý do chọn \"đồng hồ riêng + dữ liệu\" thay vì kiểu UART một dây:"),
  B("**Rx không cần biết tốc độ:** Rx đi theo cạnh CLK của Tx. Vì vậy cơ chế thích nghi chỉ cần đổi tốc độ ở phía Tx, không phải thương lượng với Rx."),
  B("**Không bị ảnh hưởng bởi sai lệch tần số và jitter** giữa hai task, không cần start bit hay nhồi bit."),
  B("**Hiệu quả lấy mẫu:** với bit-bang, Rx chỉ cần khoảng 2 lần đọc GPIO cho mỗi bit, trong khi kiểu UART cần lấy mẫu dư 3–8 lần đọc mỗi bit."),
  B("**Có kênh phản hồi miễn phí:** dây DAT đổi chiều sau mỗi khung để Rx trả lời, không cần dây thứ ba."),
  H2("3.4 Biểu diễn bit và lấy mẫu"),
  ...FIGURE("fig_bit_timing.png", "3.2", "Giản đồ thời gian biểu diễn bit: CLK đổi mức sau mỗi bit, Rx lấy mẫu DAT tại mỗi cạnh"),
  P("**Phía Tx**, với mỗi bit (MSB trước): ghi mức DAT → chờ `setup = T/2` → đảo CLK → chờ đến hết chu kỳ bit `T`. Thời điểm được tính theo **lịch tuyệt đối** (`t += period`) bằng bộ đếm `CCOUNT`, nên sai số của từng bit không cộng dồn."),
  P("**Phía Rx**: vòng lặp đọc liên tục `GPIO_IN_REG`. Khi bit CLK khác với lần đọc trước, Rx lấy bit DAT **từ chính lần đọc đó**. Vì CLK và DAT được chụp cùng một lúc nên không có độ trễ giữa thời điểm phát hiện cạnh và thời điểm đọc dữ liệu."),
  ...CODE([
    "/* Rx: chờ CLK đổi mức; CLK và DAT nằm trong cùng một lần đọc GPIO_IN */",
    "for (;;) {",
    "    const uint32_t in = REG_READ(GPIO_IN_REG);",
    "    if ((in ^ s_rx_last) & RX_CLK_M) {      /* CLK vừa đổi mức */",
    "        s_rx_last = in;",
    "        *in_out = in;                        /* DAT nằm trong in */",
    "        return true;",
    "    }",
    "    if (cc() - t0 > timeout) return false;",
    "}",
  ]),
  SPACER(),
  P("**Điều kiện đúng.** Gọi `L_rx` là thời gian một vòng lấy mẫu của Rx. Dữ liệu phải ổn định trước khi Rx thấy cạnh (setup – được bảo đảm vì Tx đặt DAT trước nửa chu kỳ), và lần đọc phát hiện cạnh phải xảy ra trước khi Tx đổi DAT cho bit kế tiếp (hold):"),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 120 }, children: [new TextRun({ text: "L_rx < T / 2      ⇔      R_max ≈ 1 / (2 · L_rx)", italics: true, size: 26 })] }),
  P("Như vậy tốc độ bit tối đa bị giới hạn bởi **thời gian một vòng đọc GPIO của CPU** phía Rx. Giới hạn này được kiểm chứng bằng thực nghiệm ở mục 4.2.2."),
  H2("3.5 Cấu trúc khung"),
  ...FIGURE("fig_frame.png", "3.3", "Cấu trúc khung dữ liệu"),
  ...TABLE("3.3", "Ý nghĩa các trường trong khung",
    ["Trường", "Kích thước", "Ý nghĩa"], [
      ["Preamble `AA AA`", "2 B", "Cho Rx thêm thời gian nếu thức dậy muộn"],
      ["SYNC `1A CF FC 1D`", "4 B", "Từ đồng bộ CCSDS. Rx dịch từng bit vào thanh ghi 32 bit đến khi khớp, từ đó biết chính xác ranh giới byte; dò tối đa 96 bit"],
      ["type", "1 B", "`D1` DATA, `7A` TRAIN (huấn luyện), `91` PING (thăm dò khi mất kết nối)"],
      ["seq", "1 B", "Số thứ tự cho ARQ"],
      ["len", "2 B", "Độ dài payload; Rx kiểm tra `len ≤ 1024` trước khi đọc tiếp"],
      ["payload", "0–1024 B", "Dữ liệu nhị phân bất kỳ"],
      ["CRC32", "4 B", "Tính trên header + payload"],
    ], [2.4, 1.4, 5.2]),
  P("**Truyền được nhị phân bất kỳ:** vì xung nhịp nằm trên dây riêng, dữ liệu toàn 0 hay toàn 1 vẫn tạo đủ cạnh CLK, không cần nhồi bit. Độ dài khung lấy từ trường `len`, nên payload chứa đúng chuỗi byte của SYNC cũng không gây nhầm. Nhóm đã kiểm tra bằng mô phỏng rằng từ đồng bộ không thể khớp sớm trên phần preamble, kể cả khi Rx thức dậy trễ 0–15 bit. Tổng overhead khung là 14 byte."),
  H2("3.6 Một giao dịch: đánh thức, khung, đổi chiều, trả lời"),
  ...FIGURE("fig_transaction.png", "3.4", "Các pha của một giao dịch và quyền lái dây DAT", 600),
  N("**Đánh thức.** Khi rảnh, Rx Task ngủ chờ ngắt cạnh CLK nên không tốn CPU. Tx đảo CLK một lần rồi chờ `T_WAKE = 40 µs`. ISR tắt ngắt của chân CLK (tránh bão ngắt ở tốc độ MHz) và đánh thức Rx Task.", "num1"),
  N("**Khung.** Rx vào vùng găng, dò SYNC, đọc header, payload và CRC ở tốc độ do Tx chọn.", "num1"),
  N("**Đổi chiều.** Tx nhả DAT ngay sau bit cuối (ghi 0 rồi tắt ngõ ra). Rx chỉ được lái DAT sau khi **CLK lặng ít nhất `T_IDLE = 20 µs`** – dấu hiệu chắc chắn Tx đã gửi xong và đã nhả dây.", "num1"),
  N("**Trả lời.** Rx đặt start bit = 1. Tx thấy DAT lên 1 (3 lần đọc liên tiếp để chống nhiễu) rồi cấp 16 cạnh CLK; sau mỗi cạnh Rx đặt 1 bit, Tx đọc sau 1,5 µs. Từ trả lời 16 bit = `(mã << 8) | seq`. Pha này **luôn chạy ở tốc độ cố định, chậm**, nên phản hồi vẫn tin cậy ngay cả khi khung đang được thử ở tốc độ quá cao.", "num1"),
  N("**Kết thúc.** Cạnh thứ 17 báo Rx nhả DAT; Tx chờ `T_GUARD = 5 µs` rồi mới lái lại.", "num1"),
  P("Quy tắc giữ quyền lái DAT (Tx nhả trước, Rx chỉ lái khi CLK lặng, Rx nhả ở cạnh 17, Tx chờ `T_HOLDOFF = 250 µs` khi không có trả lời) bảo đảm **hai bên không bao giờ cùng lái DAT** trong hoạt động bình thường – điều bắt buộc vì cả hai ngõ ra đều là push-pull."),
  ...TABLE("3.4", "Các mã trả lời và cách Tx xử lý",
    ["Mã", "Ý nghĩa", "Tx xử lý"], [
      ["`A5` ACK", "Nhận đúng", "Gửi khung kế tiếp"],
      ["`A6` ACK_PAUSE", "Nhận đúng, bộ đệm Rx sắp đầy", "Gửi khung kế tiếp sau 1 ms"],
      ["`3C` BUSY", "Bộ đệm Rx đầy, chưa nhận", "Chờ 1 ms rồi gửi lại, **không** hạ tốc độ"],
      ["`5A` NACK", "CRC sai / khung cụt / thừa bit", "Gửi lại, tính là lỗi kênh"],
      ["(không có start bit sau 400 µs)", "Rx không nghe thấy, dây đứt…", "Chờ 250 µs rồi gửi lại, tính là lỗi kênh"],
    ], [2.5, 3.2, 3.3]),
  H2("3.7 Bảo đảm tính chính xác"),
  B("**Đúng nội dung:** CRC32 trên header + payload."),
  B("**Không mất, không trùng:** Stop-and-Wait ARQ. Tx giữ khung đến khi nhận ACK đúng `seq`; Rx nhận ra `seq` trùng thì ACK lại nhưng không giao lần hai."),
  B("**Đúng thứ tự:** chỉ một khung chưa được xác nhận tại mỗi thời điểm."),
  B("**Phát hiện lệch bit:** nếu Rx bỏ sót một cạnh, khung bị cụt (Rx chờ cạnh và hết thời gian); nếu có cạnh giả, Rx đếm được cạnh thừa sau CRC trong `rx_wait_quiet`. Cả hai trường hợp đều trả NACK. Trường hợp còn lại bị CRC32 phát hiện."),
  B("**Điều khiển luồng:** Rx kiểm tra chỗ trống trong bộ đệm **trước khi** ACK, nên không bao giờ xác nhận một khung mà nó không lưu được."),
  H2("3.8 Cơ chế thích nghi"),
  P("Hệ thống có hai \"núm vặn\" ở phía Tx: **tốc độ bit** (14 mức, từ 250 kbps đến 8 Mbps) và **độ mạnh dòng ra** của hai chân Tx (mức 0–3). Rx không cần biết cấu hình đang dùng."),
  H3("3.8.1 Huấn luyện kênh"),
  ...FIGURE("fig_training.png", "3.5", "Lưu đồ huấn luyện kênh", 400),
  P("Hệ thống không biết trước độ dài dây: chính các khung thử \"đo\" kênh truyền. Khung huấn luyện mang 512 byte giả ngẫu nhiên để có đủ mọi tổ hợp bit. Một mức tốc độ chỉ được coi là đạt khi **cả 8 khung liên tiếp được ACK ngay lần đầu**. Tốc độ vận hành lùi lại 1 mức (≈ 15%) so với mức cao nhất đạt được để chừa biên an toàn. Khi hai mức drive cho cùng tốc độ, hệ thống chọn drive yếu hơn để giảm dội và nhiễu."),
  P("Trước khi quét, Tx gửi PING ở cấu hình an toàn đến khi có ACK (\"khởi động\"). Bước này được bổ sung sau thực nghiệm (mục 4.2.2): giao dịch đầu tiên sau khi khởi động luôn hỏng và trước đây đã làm cấu hình đầu tiên bị đánh giá sai."),
  H3("3.8.2 Thích nghi khi đang chạy (ARF)"),
  B("**2 lỗi liên tiếp** (NACK, không trả lời hoặc trả lời sai) → **hạ 1 mức**."),
  B("**300 khung đúng liên tiếp** → **thử tăng 1 mức**; nếu khung thử đầu tiên lỗi thì quay lại ngay."),
  B("BUSY/PAUSE do bên nhận bận, không phải lỗi kênh, nên **không** làm hạ tốc độ."),
  P("Nhờ vậy liên kết bám theo thay đổi của kênh (thay dây, nhiễu tăng/giảm) mà không cần huấn luyện lại toàn bộ."),
  H2("3.9 Xử lý lỗi và phục hồi kết nối"),
  ...FIGURE("fig_state.png", "3.6", "Máy trạng thái của liên kết"),
  B("Mọi thao tác chờ đều có giới hạn thời gian: Rx chờ cạnh tối đa 20 µs trong khung, 300 µs cho cạnh đầu tiên, 100 µs mỗi cạnh trong pha trả lời; Tx chờ start bit tối đa 400 µs."),
  B("Lỗi liên tiếp làm ARF hạ dần tốc độ; **8 lỗi liên tiếp ở mức thấp nhất (250 kbps)** → trạng thái **DOWN**."),
  B("Ở DOWN, Tx gửi PING mỗi 100 ms. Khi PING được ACK (dây đã nối lại) → **huấn luyện lại**, vì độ dài dây có thể đã khác → UP."),
  B("Khung DATA đang chờ ACK được giữ nguyên qua sự cố, nên **không mất dữ liệu**; ứng dụng chỉ bị chậm lại vì `link_send()` bị chặn khi bộ đệm đầy."),
  B("Để demo không cần rút dây, giữ nút BOOT (GPIO0) làm Rx bỏ qua mọi khung, giả lập đứt dây."),
  H2("3.10 Bảo đảm thời gian thực"),
  ...TABLE("3.5", "Các kỹ thuật bảo đảm thời gian thực",
    ["Kỹ thuật", "Lý do"], [
      ["Tx ghim core 0, Rx ghim core 1, ưu tiên cao nhất", "Hai bên chạy song song thật sự"],
      ["Vòng gửi/nhận khung nằm trong `portENTER_CRITICAL`", "Ngắt tick hay chuyển task giữa khung sẽ làm Rx bỏ sót cạnh"],
      ["Hàm truyền/nhận đặt trong IRAM (`IRAM_ATTR`)", "Tránh trễ do cache flash bị trượt"],
      ["Đọc/ghi trực tiếp thanh ghi `W1TS/W1TC`, `GPIO_IN`", "Nhanh hơn nhiều so với `gpio_set_level()`"],
      ["Rx bật lại ngắt CLK ngay trong vùng găng, trước khi thoát", "Không lỡ cạnh đánh thức của khung kế tiếp"],
      ["Vùng găng dài nhất ≈ 33 ms (khung 1 KB ở 250 kbps)", "Nhỏ hơn interrupt watchdog (đặt 800 ms)"],
    ], [4.6, 4.4]),
  H2("3.11 Cấu trúc mã nguồn"),
  ...TABLE("3.6", "Các tệp mã nguồn chính",
    ["Tệp", "Nội dung"], [
      ["`main/link_config.h`", "Chân GPIO, các hằng thời gian, tham số thích nghi, kích thước bộ đệm"],
      ["`main/gpio_link.h/.c`", "Giao thức: Tx Task, Rx Task, huấn luyện, ARF, phục hồi; API `link_send/recv/get_stats`"],
      ["`main/main.c`", "Chương trình kiểm thử: hiệu chuẩn GPIO, producer/consumer, pha 1 kiểm tra 1 MB, pha 2 in thống kê + CSV"],
      ["`tools/log_csv.py`", "Ghi log và tổng hợp goodput theo độ dài dây vào `results/summary.csv`"],
      ["`sdkconfig.defaults`", "CPU 240 MHz, tick 1 ms, watchdog, tối ưu tốc độ"],
    ], [2.6, 6.4]),
  P("Vòng phát của Tx (rút gọn) minh hoạ cách dùng lịch thời gian tuyệt đối:"),
  ...CODE([
    "for (int k = 7; k >= 0; k--) {               /* MSB trước */",
    "    REG_WRITE(((b >> k) & 1u) ? GPIO_OUT_W1TS_REG",
    "                              : GPIO_OUT_W1TC_REG, TX_DAT_M);",
    "    while (cc() - t < setup) { }             /* chờ T/2 */",
    "    clk ^= 1u;                               /* mỗi cạnh = 1 bit */",
    "    REG_WRITE(clk ? GPIO_OUT_W1TS_REG",
    "                  : GPIO_OUT_W1TC_REG, TX_CLK_M);",
    "    t += period;                             /* lịch tuyệt đối */",
    "    while ((int32_t)(cc() - t) < 0) { }",
    "}",
  ]),
];

// ---------------- CHƯƠNG 4
const ch4 = [
  H1("CHƯƠNG 4. KẾT QUẢ THỰC NGHIỆM"),
  H2("4.1 Thử nghiệm"),
  H3("4.1.1 Chuẩn bị phần cứng và phần mềm"),
  B("Bo ESP32-WROOM-32 DevKit (chip v3.1) nối máy tính qua USB (`/dev/ttyUSB0`)."),
  B("Hai dây jumper dài **20 cm**: D18 ↔ D21 (CLK), D19 ↔ D22 (DAT), cắm trực tiếp vào header của bo; không dùng dây GND bổ sung."),
  B("Chế độ **loopback** (đặt `LINK_LOOPBACK_NO_WIRE = 1`): Tx và Rx dùng chung chân qua GPIO Matrix, không qua dây, dùng làm mốc tham chiếu để tách ảnh hưởng của dây khỏi giới hạn của CPU."),
  B("Firmware biên dịch bằng ESP-IDF v5.5.5; `tools/log_csv.py` reset bo, đọc cổng serial 115200 baud và ghi kết quả."),
  H3("4.1.2 Kịch bản thử nghiệm"),
  ...TABLE("4.1", "Các kịch bản thử nghiệm",
    ["Kịch bản", "Cách làm", "Chỉ tiêu"], [
      ["Hiệu chuẩn", "Đo trung bình 2000 lần đọc `GPIO_IN` và 2000 lần ghi `GPIO_OUT`", "Chu kỳ CPU mỗi lần truy cập"],
      ["Tính chính xác (pha 1)", "Gửi đúng 1 048 583 byte giả ngẫu nhiên, cắt thành mẩu ngẫu nhiên 1–1500 byte; bên nhận sinh lại cùng chuỗi và so từng byte, chờ thêm 500 ms để phát hiện byte thừa", "Số byte sai, byte thiếu/thừa, PASS/FAIL"],
      ["Huấn luyện", "Reset bo nhiều lần, ghi kết quả huấn luyện theo từng drive", "Tốc độ tối đa mỗi drive, cấu hình được chọn"],
      ["Goodput (pha 2)", "Truyền liên tục 30–40 s, mỗi giây ghi goodput thực nhận tại consumer", "Goodput trung bình/min/max, số lần gửi lại"],
      ["Phục hồi", "Rút dây / giữ nút BOOT khi đang chạy, sau đó cắm lại / thả nút", "Thời gian phát hiện, phục hồi, mất dữ liệu"],
      ["Theo độ dài dây", "Lặp lại kịch bản goodput với 20 cm, 50 cm, 1 m, 2 m, …", "Goodput và cấu hình theo độ dài"],
    ], [2, 4.6, 2.4]),
  H2("4.2 Phân tích kết quả"),
  H3("4.2.1 Kết quả thử nghiệm"),
  H4("a) Hiệu chuẩn chi phí truy cập GPIO"),
  P("Ở 240 MHz, một lần đọc `GPIO_IN` mất trung bình **21,5 chu kỳ (89 ns)**, một lần ghi `GPIO_OUT` mất **13,0 chu kỳ (54 ns)**. Đọc chậm hơn ghi vì lệnh đọc phải chờ dữ liệu trả về từ bus APB, còn lệnh ghi có thể được đệm."),
  H4("b) Tính chính xác"),
  P("Kết quả pha 1 với dây 20 cm (lặp lại 3 lần sau khi sửa lỗi, cả 3 lần cho cùng kết quả):"),
  ...TABLE("4.2", "Kết quả kiểm tra tính chính xác (pha 1)",
    ["Cấu hình", "Byte gửi", "Byte nhận", "Byte sai", "Byte thừa", "Thời gian", "Kết quả"], [
      ["Dây 20 cm", "1 048 583", "1 048 583", "0", "0", "3,387 s", "**PASS**"],
      ["Loopback", "1 048 583", "1 048 583", "0", "0", "—", "**PASS**"],
    ], [1.6, 1.4, 1.4, 1, 1, 1.2, 1.1]),
  P("Ngoài pha 1, ở pha 2 consumer tiếp tục so từng byte: **17,74 MB** trong một lần chạy 60 s và **11,20 MB** trong lần đo 40 s với dây 20 cm đều có **0 byte sai**. Trong suốt các lần chạy, Rx đã phát hiện và báo NACK cho hàng chục khung hỏng (CRC sai do ARF thử tốc độ quá cao) và tất cả đều được gửi lại thành công – cơ chế phát hiện lỗi và ARQ hoạt động đúng như thiết kế."),
  H4("c) Huấn luyện kênh"),
  ...TABLE("4.3", "Tốc độ tối đa qua huấn luyện theo từng mức drive (dây 20 cm và loopback)",
    ["Lần chạy", "Drive 0", "Drive 1", "Drive 2", "Drive 3", "Cấu hình chọn"], [
      ["20 cm – lần 1", "3000", "3000", "3000", "3000", "drive 0, 2500 kbps"],
      ["20 cm – lần 2", "3000", "3000", "3000", "3000", "drive 0, 2500 kbps"],
      ["20 cm – lần 3", "3000", "3000", "3000", "**500**", "drive 0, 2500 kbps"],
      ["20 cm – đo goodput", "3000", "3000", "3000", "3000", "drive 0, 2500 kbps"],
      ["Loopback", "3000", "3000", "3000", "3000", "drive 0, 2500 kbps"],
    ], [2.2, 1.2, 1.2, 1.2, 1.2, 2.4]),
  P("Ở mọi mức drive, tốc độ cao nhất đạt được là 3000 kbps và lỗi xuất hiện ở 3500 kbps với mã NACK do CRC sai. Kết quả trùng với loopback cho thấy ở 20 cm, **dây chưa phải yếu tố giới hạn**. Ngay sau huấn luyện, hệ thống vận hành ở 2500 kbps (lùi 1 mức), rồi ARF tăng lên 3000 kbps sau 300 khung đúng (khoảng 1 s). Lần chạy thứ 3, drive 3 (≈ 40 mA) thất bại sớm ở 1000 kbps với lỗi không có trả lời: dòng ra quá mạnh làm cạnh quá dốc, gây dội và cạnh giả. Hiện tượng không lặp lại ở mọi lần chạy, nên đây là hiện tượng nằm sát ngưỡng – đúng lý do thiết kế ưu tiên drive yếu hơn khi hoà."),
  H4("d) Goodput"),
  ...FIGURE("fig_goodput_time.png", "4.1", "Goodput theo thời gian: dây 20 cm và loopback"),
  ...TABLE("4.4", "Goodput theo độ dài dây",
    ["Độ dài", "Pha 1", "Tốc độ ổn định", "Goodput TB", "Min – Max", "Gửi lại", "Hiệu suất"], [
      ["Loopback", "PASS", "3000 kbps", "2556 kbps", "2544 – 2575", "69 / 12 010 (0,57%)", "85,2%"],
      ["**20 cm**", "**PASS**", "**3000 kbps**", "**2556 kbps**", "2544 – 2573", "89 / 16 559 (0,54%)", "85,2%"],
      ["50 cm", "[[chưa đo]]", "", "", "", "", ""],
      ["1 m", "[[chưa đo]]", "", "", "", "", ""],
      ["2 m", "[[chưa đo]]", "", "", "", "", ""],
      ["[[… m]]", "[[chưa đo]]", "", "", "", "", ""],
    ], [1.2, 1.4, 1.4, 1.3, 1.5, 2.1, 1.1]),
  P("Goodput ổn định ở **≈ 2,56 Mbps**, dao động chưa tới ±0,7%, và đạt **85% tốc độ bit danh định**. Goodput tụt một lần ở giây thứ 5 vì pha 1 kết thúc và bên nhận chờ 500 ms để kiểm tra byte thừa, không phải do lỗi liên kết. Các mốc 50 cm trở lên sẽ được bổ sung khi có dây; quy trình đo giữ nguyên (`python tools/log_csv.py --label <độ dài>`)."),
  H4("e) Phục hồi kết nối"),
  P("[[Bổ sung số đo: rút dây CLK / dây DAT / giữ nút BOOT 5 s – thời gian từ lúc rút đến LINK=DOWN, thời gian từ lúc cắm lại đến UP, số byte sai sau phục hồi (kỳ vọng 0).]]"),
  ...TABLE("4.5", "Kết quả thử nghiệm phục hồi kết nối",
    ["Kịch bản", "Phát hiện (ms)", "Phục hồi (ms)", "Mất / sai dữ liệu"], [
      ["Rút dây CLK", "[[…]]", "[[…]]", "[[…]]"],
      ["Rút dây DAT", "[[…]]", "[[…]]", "[[…]]"],
      ["Giữ nút BOOT 5 s", "[[…]]", "[[…]]", "[[…]]"],
      ["Thay dây ngắn → dài, không reset", "[[…]]", "[[…]]", "[[…]]"],
    ], [3.4, 1.8, 1.8, 2]),
  H3("4.2.2 Hiệu chỉnh và đánh giá"),
  H4("a) Lỗi được phát hiện và sửa trong quá trình thực nghiệm"),
  P("Ở những lần chạy đầu, drive 0 (và có lần cả drive 1) luôn bị đánh giá là \"không chạy được ở bất kỳ tốc độ nào\", trong khi drive 2 đạt 3000 kbps – vô lý về mặt vật lý với dây 20 cm. Nhóm thêm log chẩn đoán vào hàm huấn luyện và thấy: khung **đầu tiên** sau khởi động luôn bị Rx báo \"khung cụt\" (NACK), bất kể cấu hình. Khung đó rơi đúng vào cấu hình đầu tiên được thử (drive 0, 250 kbps), làm cả drive 0 bị loại. Cách sửa: gửi PING \"khởi động\" ở cấu hình an toàn trước khi bắt đầu quét. Sau khi sửa, cả 4 mức drive đều đạt 3000 kbps (Bảng 4.3). Bài học: phép đo kênh phải được cách ly khỏi các hiệu ứng khởi động."),
  H4("b) Giới hạn tốc độ do CPU lấy mẫu"),
  P("Theo mục 3.4, điều kiện hold là `L_rx < T/2`. Hình 4.2 so sánh `T/2` (tính theo chu kỳ CPU) ở từng tốc độ với thời gian một vòng lấy mẫu của Rx."),
  ...FIGURE("fig_rx_budget.png", "4.2", "Ngân sách thời gian lấy mẫu của Rx theo tốc độ bit"),
  P("Ở 3000 kbps, `T/2 = 40` chu kỳ và mọi khung qua được; ở 3500 kbps, `T/2 ≈ 34` chu kỳ và khung bị lỗi CRC. Từ đó suy ra thời gian một vòng lấy mẫu của Rx nằm trong khoảng **34–40 chu kỳ (≈ 140–167 ns)**. Con số này phù hợp với cấu tạo vòng lặp: một lần đọc `GPIO_IN` 21,5 chu kỳ cộng các lệnh so sánh, đọc `CCOUNT` và rẽ nhánh. Phía Tx không phải nút thắt: tốc độ thực đo được là 2999 kbps so với 3000 kbps danh định. Kết luận: **ở dây ngắn, trần goodput do tốc độ CPU đọc GPIO quyết định, không do dây.**"),
  H4("c) Overhead giao thức và ảnh hưởng của kích thước khung"),
  P("Từ số đo ở 20 cm: payload trung bình 709 byte/khung, khoảng 451 khung/s. Thời gian một khung trung bình ≈ 2219 µs, trong đó phần truyền bit dữ liệu ở 3000 kbps là (14 + 709) × 8 / 3 ≈ 1928 µs; phần còn lại **≈ 291 µs/khung** là overhead (đánh thức 40 µs, chờ lặng 20 µs, pha trả lời ≈ 30 µs, tính CRC, phần mềm và các lần gửi lại)."),
  ...FIGURE("fig_goodput_payload.png", "4.3", "Goodput theo kích thước payload: mô hình overhead và điểm đo thực tế"),
  P("Theo mô hình `Goodput = 8L / (T_oh + (14 + L)·8 / R)`, nếu mọi khung đều đầy 1024 byte thì goodput đạt khoảng **2678 kbps** (+4,8%); với khung 4096 byte, khoảng **2912 kbps** (+14%). Đây là các giá trị **dự đoán**, chưa đo. Payload trung bình chỉ 709 byte vì Tx lấy ngay những gì đang có trong bộ đệm thay vì chờ đủ khung. Giả thuyết của nhóm (chưa kiểm chứng): producer chạy cùng core 0 với Tx, mà Tx chiếm phần lớn thời gian trong vùng găng, nên producer không kịp sinh đủ 1024 byte giữa hai khung."),
  H4("d) Chi phí của ARF"),
  P("Trong 40 s đo, ARF thử tăng lên 3500 kbps 36 lần và hạ về 35 lần – trung bình gần 1 lần mỗi giây, đúng chu kỳ 300 khung. Mỗi lần thử thất bại tốn 2–3 lần gửi lại, giải thích phần lớn tỉ lệ gửi lại 0,54%. Chi phí này nhỏ (< 1% thời gian) nhưng cho thấy đúng điểm yếu đã biết của ARF trên kênh ổn định (mục 2.6)."),
  H4("e) Ảnh hưởng của độ dài dây (dự đoán, chờ kiểm chứng)"),
  P("Với dây ngắn (≤ 1 m), trễ lan truyền (≈ 5 ns/m) và thời gian lên do điện dung (cỡ 10–20 ns) đều nhỏ hơn nhiều so với nửa chu kỳ bit ở 3000 kbps (167 ns), nên nhóm dự đoán goodput gần như không đổi. Khi dây dài hơn, dội và xuyên âm tạo cạnh giả trên CLK; với thiết kế DDR mỗi cạnh giả là một bit thừa, dẫn tới NACK, ARF hạ tốc độ, và huấn luyện có thể chọn drive yếu hơn. [[Cập nhật nhận xét này theo số đo thực tế ở mục 4.2.1-d.]]"),
  ...TABLE("4.6", "Tổng hợp các yếu tố giới hạn hiệu năng",
    ["Yếu tố", "Ảnh hưởng đo được / ước lượng", "Hướng cải thiện"], [
      ["Tốc độ đọc GPIO của Rx (APB)", "Trần 3000 kbps (L_rx ≈ 34–40 chu kỳ)", "Rút gọn vòng lấy mẫu; giới hạn cứng của bit-bang trên ESP32"],
      ["Overhead giao thức", "≈ 291 µs/khung, ≈ 13% thời gian", "Khung lớn hơn; T_IDLE tỉ lệ theo tốc độ; chế độ burst bỏ T_WAKE"],
      ["Khung chưa đầy", "709/1024 byte trung bình", "Gom dữ liệu đủ khung; giảm tải CPU cho producer"],
      ["ARF thử tăng định kỳ", "≈ 0,5% khung phải gửi lại", "Dùng AARF (tăng dần ngưỡng thử)"],
      ["Đặc tính dây (dội, xuyên âm)", "Chưa thấy ở 20 cm; drive 3 đôi khi lỗi", "Huấn luyện drive; lọc chống nhiễu ở Rx; tách dây CLK/DAT"],
    ], [2.6, 3.2, 3.2]),
];

// ---------------- CHƯƠNG 5
const ch5 = [
  H1("CHƯƠNG 5. KẾT LUẬN VÀ HƯỚNG PHÁT TRIỂN"),
  H2("5.1 Kết luận"),
  P("Đề tài đã thiết kế và hiện thực một liên kết truyền thông hai dây hoàn toàn bằng bit-bang GPIO giữa hai task trên hai nhân của ESP32, đáp ứng toàn bộ ràng buộc của đề bài. Các kết quả chính:"),
  B("**Thiết kế giao thức hoàn chỉnh:** dây CLK kiểu DDR giúp Rx lấy mẫu không cần biết tốc độ; dây DAT hai chiều mang cả dữ liệu lẫn phản hồi; khung có từ đồng bộ CCSDS và CRC32."),
  B("**Tính chính xác:** truyền đúng 1 048 583 byte với 0 byte sai, 0 byte thừa; hơn 28 MB dữ liệu được kiểm tra từng byte ở pha truyền liên tục mà không có lỗi."),
  B("**Goodput:** ≈ 2,56 Mbps với dây 20 cm, đạt 85% tốc độ bit danh định 3000 kbps; trần tốc độ được giải thích định lượng bằng thời gian đọc GPIO của CPU (89 ns/lần, vòng lấy mẫu 34–40 chu kỳ)."),
  B("**Thích nghi:** huấn luyện quét 14 mức tốc độ × 4 mức drive và ARF khi chạy, tự chọn cấu hình mà không cần người dùng can thiệp."),
  B("**Xử lý lỗi:** timeout ở mọi bước, trạng thái DOWN, PING định kỳ và huấn luyện lại; dữ liệu đang chờ không bị mất qua sự cố."),
  B("**Gỡ lỗi bằng thực nghiệm:** phát hiện và sửa lỗi khung đầu tiên sau khởi động làm sai kết quả huấn luyện."),
  P("Hạn chế: chưa có số đo với dây dài hơn 20 cm và chưa có số đo định lượng thời gian phục hồi; goodput còn bị giảm bởi khung chưa đầy và overhead cố định mỗi khung; mã trả lời BUSY (`3C`) và ACK (`A5`) chỉ khác nhau 4 bit nên về lý thuyết vẫn có xác suất rất nhỏ bị nhầm lẫn."),
  H2("5.2 Hướng phát triển"),
  B("**Tăng goodput:** khung 4 KB, `T_IDLE` tỉ lệ theo tốc độ, chế độ burst giữ Rx ở vòng lấy mẫu khi có dữ liệu liên tục; tối ưu vòng lấy mẫu của Rx (bỏ bớt lệnh kiểm tra timeout trong vòng lặp nóng)."),
  B("**Tăng độ dài dây:** bộ lọc chống nhiễu ở Rx (chỉ chấp nhận cạnh CLK khi mức mới ổn định qua 2–3 lần đọc), và đưa bộ lọc thành tham số thích nghi thứ ba bên cạnh tốc độ và drive."),
  B("**Thích nghi tốt hơn:** thay ARF bằng AARF để giảm số lần thử thất bại trên kênh ổn định; thích nghi cả kích thước khung theo tỉ lệ lỗi."),
  B("**Tin cậy hơn:** thêm byte kiểm tra (ví dụ `~seq`) vào từ trả lời; thay Stop-and-Wait bằng Go-Back-N."),
  B("**Phần cứng khác:** trên ESP32-S3/C3, tính năng Dedicated GPIO cho phép CPU truy cập chân mà không qua bus APB, có thể nâng trần tốc độ đáng kể."),
];

// ---------------- Tài liệu tham khảo
const refs = [
  "Espressif Systems, *ESP32 Technical Reference Manual*, Version 5.x.",
  "Espressif Systems, *ESP-IDF Programming Guide v5.5*: GPIO, FreeRTOS (SMP), Interrupt Allocation.",
  "NXP Semiconductors, *UM10204 – I²C-bus specification and user manual*, Rev. 7.0, 2021.",
  "CCSDS, *TM Synchronization and Channel Coding*, CCSDS 131.0-B, Blue Book.",
  "A. Kamerman and L. Monteban, \"WaveLAN-II: A high-performance wireless LAN for the unlicensed band,\" *Bell Labs Technical Journal*, pp. 118–133, Summer 1997.",
  "M. Lacage, M. H. Manshaei, and T. Turletti, \"IEEE 802.11 rate adaptation: A practical approach,\" in *Proc. ACM MSWiM*, 2004.",
  "A. S. Tanenbaum and D. J. Wetherall, *Computer Networks*, 5th ed. Pearson, 2011.",
  "Texas Instruments, *SLVA704 – Understanding the I²C Bus*, Application Report.",
  "Nguyễn Tiến Dũng, *Bài giảng Hệ thống nhúng – Tuần 8: I2C Communication*, Trường Điện – Điện tử, ĐHBK Hà Nội.",
  "MIPI Alliance, *MIPI I3C Specification* (chế độ HDR-DDR); Microchip Technology, tài liệu mô-đun I3C, mục HDR Double Data Rate Mode.",
  "H. Johnson and M. Graham, *High-Speed Digital Design: A Handbook of Black Magic*. Prentice Hall, 1993.",
  "W. W. Peterson and D. T. Brown, \"Cyclic codes for error detection,\" *Proceedings of the IRE*, vol. 49, no. 1, pp. 228–235, 1961.",
];
const refSec = [
  H1n("TÀI LIỆU THAM KHẢO"),
  ...refs.map((r, i) => new Paragraph({ children: runs(`[${i + 1}] ${r}`), spacing: { after: 100, line: 300 }, indent: { left: 567, hanging: 567 } })),
];

// ================================================================== DỰNG TÀI LIỆU
const body = [...ch1, ...ch2, ...ch3, ...ch4, ...ch5, ...refSec];
// danh mục hình/bảng (sau khi figList/tabList đã đầy)
front.splice(listsPlaceholderIndex, 0, ...frontSections());

const page = { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1701, right: 1134 } };
const header = () => new D.Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT,
  border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: "8A8F98", space: 4 } },
  children: [new TextRun({ text: "Báo cáo BTL Hệ thống nhúng – Giao thức truyền 2 dây bằng GPIO trên ESP32", italics: true, size: 20, color: "595959" })] })] });
const footer = (fmt) => new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER,
  children: [new TextRun({ children: [PageNumber.CURRENT], size: 22 })] })] });

const doc = new Document({
  creator: "Nhóm BTL Hệ thống nhúng",
  title: "Báo cáo BTL – GPIO-Link",
  features: { updateFields: true },
  styles: {
    default: {
      document: { run: { font: FONT, size: 26 } },
      heading1: { run: { font: FONT, size: 32, bold: true, color: "1F3864", allCaps: true }, paragraph: { spacing: { before: 0, after: 480 }, keepNext: true, alignment: AlignmentType.CENTER,
        border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: "1F3864", space: 6 } } } },
      heading2: { run: { font: FONT, size: 28, bold: true, color: "1F3864" }, paragraph: { spacing: { before: 360, after: 160, line: 300 }, keepNext: true, keepLines: true } },
      heading3: { run: { font: FONT, size: 26, bold: true, italics: true, color: "2E5597" }, paragraph: { spacing: { before: 240, after: 120, line: 300 }, keepNext: true, keepLines: true, indent: { left: 284 } } },
      heading4: { run: { font: FONT, size: 26, bold: true, color: "000000" }, paragraph: { spacing: { before: 200, after: 100, line: 300 }, keepNext: true, keepLines: true, indent: { left: 567 } } },
    },
  },
  numbering: { config: [
    { reference: "bullets", levels: [
      { level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 567, hanging: 284 } } } },
      { level: 1, format: LevelFormat.BULLET, text: "–", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 1134, hanging: 284 } } } } ] },
    { reference: "num1", levels: [
      { level: 0, format: LevelFormat.DECIMAL, text: "%1)", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 567, hanging: 340 } } } } ] },
  ] },
  sections: [
    { properties: { page: { ...page, borders: {
        pageBorders: { display: D.PageBorderDisplay.ALL_PAGES, offsetFrom: D.PageBorderOffsetFrom.PAGE },
        pageBorderTop: { style: BorderStyle.DOUBLE, size: 12, color: "1F3864", space: 24 },
        pageBorderBottom: { style: BorderStyle.DOUBLE, size: 12, color: "1F3864", space: 24 },
        pageBorderLeft: { style: BorderStyle.DOUBLE, size: 12, color: "1F3864", space: 24 },
        pageBorderRight: { style: BorderStyle.DOUBLE, size: 12, color: "1F3864", space: 24 } } } }, children: cover },
    { properties: { page: { ...page, pageNumbers: { start: 1, formatType: NumberFormat.LOWER_ROMAN } } }, headers: { default: header() }, footers: { default: footer() }, children: front },
    { properties: { page: { ...page, pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL } } }, headers: { default: header() }, footers: { default: footer() }, children: body },
  ],
});

Packer.toBuffer(doc).then((buf) => { fs.writeFileSync(OUT, buf); console.log("ok", OUT, figList.length, "hinh", tabList.length, "bang"); });
