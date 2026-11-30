# Pomotask — Đặc tả chức năng (giai đoạn 1: tương đương Focus To-Do 7.1.0)

> Tài liệu này mô tả **hành vi** cần tái tạo, rút ra từ việc khảo sát bộ cài
> `FocusToDo-7.1.0 Setup(en).exe` (Squirrel → Electron 18 + React/Redux bundle,
> IndexedDB, localStorage) và quan sát giao diện khi chạy.
> Không có mã nguồn, hình ảnh, âm thanh, font hay backend nào của bản gốc được tái sử dụng.
> Tên sản phẩm, logo, âm thanh, hình nền đều là tài sản mới (âm thanh tổng hợp bằng Web Audio,
> icon từ Lucide – MIT, hình nền timer bằng gradient CSS).

## 1. Kết quả khảo sát bộ cài

| Hạng mục | Phát hiện |
|---|---|
| Đóng gói | Squirrel.Windows (`Update.exe` + `FocusToDo7E-7.1.0-full.nupkg`) |
| Runtime | Electron 18, `electron-store` (lưu kích thước cửa sổ) |
| Main process | Cửa sổ tối thiểu 1016×629, mặc định 1216×759, nhớ trạng thái maximize; đóng cửa sổ = ẩn xuống khay; khay có menu *Quit*; single-instance; thanh tiến trình taskbar theo timer; thông báo hệ thống (click → mở cửa sổ) |
| Renderer | React + Redux + react-dnd + moment + jQuery, bundle `main.js` 2,2 MB |
| Lưu trữ | IndexedDB: `Project`, `Task`, `Subtask`, `Pomodoro`, `Schedule`, `Group`, `GroupUser`, `Message`; cờ `sync`/`dirty`; ~70 khoá localStorage cho cài đặt |
| Bridge | `openURL`, `postNotification`, `timerStateDidChange`, `getRegionCode` |
| i18n | 30 ngôn ngữ (có tiếng Việt) |

### 1.1 Nghiên cứu công khai (App Store, Chrome Web Store, đánh giá người dùng)
- Dừng pomodoro giữa chừng → **không** ghi thời gian (đánh giá người dùng) — khớp thiết kế.
- Bản ghi bị lỡ được thêm thủ công (một khối thời gian).
- Subtask có thể tính giờ; độ dài pomodoro tuỳ chỉnh theo task (iOS 7.0–7.2).
- Tính năng chỉ có ở bản iOS/desktop **mới hơn 7.1.0** — đưa vào backlog giai đoạn 2, không thuộc phạm vi tương đương 7.1.0:
  Strict mode (7.4), widget màn hình chính/khoá (7.6/7.9), Live Activity/Dynamic Island (8.0), Apple Watch, chặn ứng dụng (8.7),
  kéo dài thời gian khi đang chạy (8.6), "giữ màn hình sáng", lịch (calendar view), báo cáo năm (8.4).
- Không tìm thấy tài liệu chính thức về giới hạn bản miễn phí.

### 1.2 Bổ sung sau rà soát lần 2 (đã làm)
- **Lịch** (danh sách thông minh `calendar`, bật trong Cài đặt → Dự án): lưới tháng, nhiệm vụ theo hạn và theo ngày hoàn thành, "Cả ngày"/giờ nhắc, thêm nhiệm vụ cho ngày đã chọn, kéo nhiệm vụ sang ngày khác để đổi hạn. Căn cứ: chuỗi `prj_calendar`, `cal_*` và bảng `Schedule` trong bộ cài.
- **Quên mật khẩu**: `POST /auth/forgot` gửi email liên kết `/reset?token=…` (hiệu lực 1 giờ, dùng một lần, tối đa 3 email/giờ, không lộ email có tồn tại hay không); trang đặt lại do server phục vụ. Đặt lại hoặc đổi mật khẩu sẽ đăng xuất mọi thiết bị khác.
- **Xếp hạng Rừng**: theo tổng ánh nắng đã thu, cập nhật mỗi giờ (`frt_ranking`, `PrevRankForest`).
- **Hiện nhiệm vụ đã hoàn thành trong Hôm nay** (khoá `ShowFinishedTasksInToday`), mặc định bật.
- **Hạn mặc định cho nhiệm vụ mới** (khoá `DefaultDeadline`): Không / Hôm nay / Ngày mai, áp dụng khi tạo ở danh sách không có ngày ngầm định (dự án, nhãn, Tất cả, ưu tiên). *Hành vi suy ra từ tên khoá, chưa đối chiếu được với bản gốc.*
- Thời gian tập trung của từng **subtask**; **tìm kiếm** cả trong subtask.
- **Cảm ứng (iPhone)**: nhấn giữ = menu chuột phải; nhấn giữ rồi kéo = sắp xếp / chuyển dự án / đổi ngày (thả lên dự án, Hôm nay, Ngày mai, Một ngày nào đó, ô ngày trong Lịch); các nút chỉ hiện khi rê chuột luôn hiển thị trên thiết bị cảm ứng.
- **Ngôn ngữ**: theo yêu cầu, ứng dụng chỉ dùng **tiếng Việt** (không tái tạo 30 ngôn ngữ của bản gốc).
- Chưa làm: âm nền thu thật cho Quán cà phê/Thư viện/Lớp học (cần nguồn âm thanh có giấy phép).

### 1.3 Triển khai cho một người dùng (Windows + iPhone, không Mac, miễn phí)
- **iPhone**: web app cài từ Safari ("Thêm vào MH chính"), không cần Mac hay tài khoản Apple trả phí. Thông báo khi app chạy nền đi qua **Web Push** do server gửi đúng giờ (iOS 16.4 trở lên).
- **Backend**: Cloudflare Workers + D1 (gói miễn phí) thay cho server Node; cùng giao thức. Giao diện web được phục vụ cùng địa chỉ (`/api` cho API).
- **Nhóm 2 đã làm**: hợp nhất theo từng trường; Rừng hợp nhất không mất/không trùng; timer đồng bộ trực tiếp giữa máy; chặn dò mật khẩu (10 lần/15 phút/email, 30/IP); dọn tombstone sau 180 ngày; sao lưu bằng D1 Time Travel (7 ngày); báo phiên bản mới cho bản Windows; chọn loại bản ghi thủ công; phím tắt (N, Ctrl+F, Space, Esc); kiểm thử giao diện tự động.
- Chưa làm: ký số bộ cài Windows (cần chứng chỉ trả phí); quyết định có khoá Premium hay không (hiện mở toàn bộ).

### 1.4 Bố cục iPhone theo bản gốc + nâng cấp Windows (C, D)
Nguồn đối chiếu: 6 ảnh App Store (iPhone) và ảnh Google Play của Focus To-Do. Màn chính dạng danh sách dự án là **suy luận** từ nút "‹" trên ảnh (không có ảnh công khai).
- **iPhone**: màn chính = danh sách thông minh + dự án (bấm vào mở danh sách, có "‹" và vuốt từ mép trái để quay lại); thanh trên có Báo cáo, Cài đặt và menu ⋯ (Premium, Rừng, Xếp hạng, Nhóm, Thông báo); **không còn thanh tab**; nút đồng hồ **tròn đỏ** nổi giữa đáy (vòng tiến độ khi đang chạy). Danh sách: tiêu đề giữa, thống kê dạng **HH:MM**, tên nhiều dòng, **#nhãn** trong tên, nút ▶ bên phải, **subtask mở ngay trong danh sách**, nhiệm vụ lặp có icon vòng. Đồng hồ: **vòng tròn mảnh**, nút "▶ Bắt đầu tập trung", thanh dưới **Nghiêm ngặt · Chế độ · Toàn màn hình · Âm nền**; âm nền dạng danh sách có nút chọn. Lịch mặc định dạng **Ngày** (dải tuần + 2 cột Đã lên lịch / Đã hoàn thành theo giờ). App nhớ danh sách đang mở khi mở lại.
- **D (iPhone)**: Chế độ nghiêm ngặt (Tắt / Úp điện thoại / Cấm thoát app, 10 giây ân hạn); hàng công cụ thêm nhanh (Hôm nay, Ngày mai, Ưu tiên, Pomodoro, Dự án); thanh tiến độ mục tiêu ngày trong "Hôm nay".
- **C (Windows)**: phím tắt thêm nhanh toàn hệ thống (Ctrl+Alt+Space, tự chuyển sang Ctrl+Shift+Space / Ctrl+Alt+N nếu bị chiếm); nút Bắt đầu/Tạm dừng/Dừng/Bỏ qua trên **taskbar**; **khay hệ thống** hiện thời gian còn lại + menu điều khiển; **cửa sổ mini** nổi trên cùng; **khởi động cùng Windows**; bảng lệnh **Ctrl+K**; phím ↑/↓ chọn nhiệm vụ, Delete xoá (có xác nhận).
- Chưa làm: nút hành động ngay trong thông báo Windows (cần toast XML riêng của Windows).

### 1.5 Xuất/nhập JSON + thời gian trên taskbar (đã làm)
- **Xuất** (Cài đặt → Dữ liệu (JSON), hoặc Ctrl+K "Xuất dữ liệu"): toàn bộ dự án, nhãn, nhiệm vụ (tên dự án/nhãn thay cho id, giờ địa phương, nhiệm vụ con, lặp lại, ước tính, phút đã tập trung), tóm tắt và lịch sử Pomodoro — để người khác/AI đọc hiểu ngữ cảnh. Định dạng: [JSON-FORMAT.md](JSON-FORMAT.md).
- **Nhập**: dán hoặc mở file → "Kiểm tra" hiện xem trước (số nhiệm vụ mới/cập nhật, dự án/nhãn mới, lỗi từng mục bằng tiếng Việt) → "Nhập". Trùng `id` hoặc trùng tên + dự án + ngày thì cập nhật, không nhân bản. Có nút sao chép hướng dẫn kèm ví dụ để gửi cho AI.
- **Taskbar Windows**: số phút còn lại vẽ thành huy hiệu trên nút ứng dụng ở taskbar (overlay icon) và thay icon ở khay hệ thống — luôn nhìn thấy, không cần rê chuột, không cần cửa sổ mini. Đỏ = tập trung, xanh = nghỉ, xám = tạm dừng, ✓ = hết Pomodoro. Tiêu đề cửa sổ là "mm:ss · nhiệm vụ" (hiện trên taskbar nếu bật nhãn taskbar).

### 1.6 Thú ảo + album thẻ (thay cho tính năng Rừng)
- **Bỏ Rừng.** Thay bằng **Thú ảo**: 6 nhân vật (Tomi cà chua, Bông cừu mây, Mochi mèo thời gian, Lumi cú đêm, Kai cáo lửa, Sora rồng mầm ngọc), mỗi con 4 dạng tiến hóa. Hình do `scripts/pet_art.py` tách từ bảng nhân vật thành PNG nền trong suốt ở `client/public/pets`.
- **Chỉ mở khóa pet bằng cách mở thẻ**, không mua thẳng. Lên dạng thì bằng cho ăn, xem 1.7. Xu kiếm từ phút tập trung (60 phút đầu mỗi ngày nhân đôi), Pomodoro và nhiệm vụ hoàn thành, mục tiêu ngày, chuỗi ngày. Bản ghi thủ công không tính xu.
- **Album 50 thẻ**, mỗi pet một bộ riêng: pet càng hiếm thì bộ càng nhiều thẻ cao cấp. 4 độ hiếm (Thường, Hiếm, Sử thi, Huyền thoại). Thẻ pet mở khóa pet, thẻ huyền thoại mở trang phục.
- **Gói**: Đồng 120 xu (3 thẻ), Bạc 300 xu (5 thẻ, chắc chắn có Hiếm+), Vàng 600 xu (10 thẻ, chắc chắn có Sử thi+). Bảo đảm Sử thi sau 15 gói, Huyền thoại sau 90 gói. Mục tiêu ngày tặng 1 gói Đồng.
- **Thẻ trùng**: thành bụi sao, đổi lấy đúng thẻ còn thiếu hoặc đổi ra gói; lò hợp nhất gộp 10 thẻ trùng thành 1 thẻ hiếm hơn, không bao giờ dùng bản cuối cùng.
- **Sao ước**: mỗi gói cho sao, đủ 150 sao thì nhận thẳng thẻ pet hiếm nhất còn thiếu (trần cho người xui).
- **Đồng bộ**: trạng thái là nhật ký sự kiện chỉ thêm, hợp nhất theo id ở `PUT /api/pet`, nên hai máy không bị cộng đôi hay mất. Xu được tính lại từ bản ghi tập trung đã đồng bộ nên luôn khớp.
- **Nhịp độ** đã mô phỏng bằng `scripts/gacha-sim.mjs` (5.000 người mỗi mức): 4 giờ/ngày thì người may có Sora sau ~2 tuần, người thường ~5-6 tuần, người xui ~2 tháng; đủ album 33-82 ngày.
### 1.7 Nuôi pet gắn với lên và hạ cấp (mức Khắc nghiệt)
- **Điểm nuôi riêng từng pet** quyết định dạng: dạng 2 ở 150 điểm, dạng 3 ở 600 điểm; tụt dưới 120 / 480 là mất dạng (khoảng đệm để không nhảy qua lại).
- **Thức ăn chỉ đến từ Pomodoro**: mỗi phiên hoàn thành (không tính bản ghi thủ công) cho 1 phần, **hỏng sau 48 giờ**. Mỗi phần: +40% độ no, +8 điểm nuôi, **tối đa 6 phần tính điểm mỗi ngày** nên không cày bù được.
- **Đói thì mất điểm**: độ no tụt 6%/giờ lúc pet thức; hết no là trừ 2 điểm/giờ. **Pet ngủ 22h–8h**, không đói và không mất điểm trong lúc đó.
- **Phạt thêm**: ngày không có Pomodoro nào trừ 20 điểm; pet đang đói thì **xu kiếm được giảm 20%** (tính theo số giờ đói trong ngày).
- **Pet không được chọn** chạy chậm bằng 1/3, nên nuôi nhiều pet có giá nhưng không thành việc vặt.
- **Hộp thức ăn tự động 500 xu**: giữ no 3 ngày, là đường lui khi đi vắng và cũng là chỗ tiêu xu.
- **Cài đặt → Chung → Độ khó nuôi**: Dễ / Thường / Khắc nghiệt (mặc định Khắc nghiệt).
- Toàn bộ tính lại từ nhật ký sự kiện cộng bản ghi tập trung (`core/pet/care.ts`), không lưu thêm trạng thái nào nên hai máy luôn ra cùng kết quả.

### 1.8 Nhân vật minh hoạ, sân khấu trên taskbar, khung thẻ
- **Hình nhân vật**: 24 ảnh (6 pet × 4 dạng) tách từ bảng nhân vật bằng `scripts/pet_art.py`, tự dò từng con nên không bị cắt cụt.
- **Hoạt ảnh theo tâm trạng**: thở, nhún nhảy, đi, gật gù khi ăn, ngủ, rung nhẹ khi tập trung, rũ khi buồn; kèm hạt (zzz, lấp lánh, mồ hôi, vụn thức ăn).
- **Sân khấu taskbar**: cửa sổ trong suốt nằm đúng ô trống trên taskbar (mặc định rộng 224, cách mép phải 338, đo trên máy 1536px), cao bằng đúng chiều cao taskbar; chỉ bong bóng nghĩ được phép nhô lên trên. Chuột bấm xuyên qua, trừ khi trỏ vào pet.
- **Nhiều pet cùng lúc** (tối đa 4), mỗi con một làn riêng nên không đè nhau; đi lại, quay đầu, gặp nhau thì chào và hiện trái tim.
- **Bong bóng nghĩ** bám theo con đang chạy đồng hồ, có hai chấm nhỏ như đang suy nghĩ, kẹp trong mép sân khấu.
- **Sàn sân khấu**: 4 mẫu tách bằng `scripts/stage_bg.py`, vẽ bằng `border-image` 3 lát nên hai đầu giữ nguyên tỉ lệ, chỉ phần giữa giãn ngang.
- **Pet đứng trên taskbar đói nhanh hơn** (mức Khắc nghiệt: 1,6 lần) và luôn thức.
- **Khung thẻ**: 24 khung theo pet × độ hiếm, tách bằng `scripts/card_frames.py`, kéo về tỉ lệ 5:7 bằng 3 lát ngang nên bốn góc không méo.
- Chỉnh sàn, bề rộng và vị trí sân khấu trong Cài đặt → Chung.

- **Taskbar Windows**: cửa sổ trong suốt luôn trên cùng đặt pet đang chọn đứng trên taskbar kèm bong bóng thời gian còn lại (đỏ = tập trung, xanh = nghỉ, xám = tạm dừng). Bấm để chạy/tạm dừng, bấm đúp mở app, chuột phải ra menu, kéo để đổi chỗ. Tắt được trong Cài đặt -> Chung.

### 1.9 Nối trợ lý AI qua MCP (đã làm)
- **MCP server ngay trên worker**: `POST /mcp`, giao thức 2025-11-25, Streamable HTTP không trạng thái. Trợ lý (Claude, hoặc client MCP bất kỳ) đọc được việc của người dùng và tạo nhiệm vụ thẳng vào tài khoản, dùng gói thuê bao sẵn có thay vì khoá API tính tiền theo lượt.
- **Công cụ**: `get_context`, `list_tasks`, `list_projects` (chỉ đọc); `create_tasks`, `complete_task`, `delete_task` (ghi).
- **Khoá connector**: tạo trong Cài đặt → Tài khoản, chỉ lưu dạng băm SHA-256, hiện một lần, thu hồi được, tối đa 5 khoá.
- **Kế hoạch do AI gửi đi qua `planImport`** — đúng bộ kiểm tra của phần nhập JSON, nên không ghi nửa vời và không nhân bản việc trùng.
- Ghi vào D1 theo đúng cơ chế của `/sync` nên các máy nhận được ở lần đồng bộ kế tiếp.
- Hướng dẫn cắm: [MCP.md](MCP.md).

## 2. Bố cục giao diện (desktop)

- **Header**: avatar + "Đăng nhập | Đăng ký" (trái); phải: Premium, Nhóm, Rừng, Bảng xếp hạng, Báo cáo, Thông báo, Cài đặt.
- **Sidebar trái** (~270px, resize được): ô tìm kiếm; danh sách thông minh (Hôm nay, Ngày mai, Tuần này, Đã lên kế hoạch, Đã hoàn thành, …) mỗi mục hiện *thời gian ước tính* và *số task*; dự án mặc định "Tasks"; dự án/thư mục người dùng; chân: *Thêm dự án*, *Thêm nhãn*, *Thêm thư mục*.
- **Vùng giữa**: tiêu đề danh sách + nút sắp xếp; 4 thẻ thống kê (Thời gian ước tính, Task cần hoàn thành, Thời gian đã dùng, Task đã hoàn thành); ô thêm task ("Thêm task vào "X", nhấn Enter để lưu") có chọn số pomodoro ước tính (5 chấm), chọn hạn/dự án; danh sách task nhóm theo dự án; "Ẩn/Hiện task đã hoàn thành".
- **Panel chi tiết task** (phải): checkbox, nút start, tên (sửa trực tiếp), cờ ưu tiên; nhãn; Pomodoro (thực tế / ước tính = phút); Hạn; Dự án; Nhắc nhở; Lặp lại; subtask; ghi chú; chân: thu gọn, "Tạo ngày…", đặt độ dài pomodoro riêng, xoá.
- **Mini timer** nổi đáy giữa: số phút còn lại + tên task + play/pause/stop; click → mở **màn hình Timer**.
- **Màn hình Timer**: nền ảnh (chủ đề), task đang chạy (có thể bỏ), vòng tròn vạch chia + đồng hồ lớn, nút Pause/Continue/Stop/Done/Start break; dưới: Toàn màn hình, Chế độ timer (đếm ngược/đếm lên), Âm nền; bên phải: widget *Thời gian tập trung hôm nay*, *Task hôm nay*, *Bản ghi tập trung hôm nay* (dòng thời gian theo giờ) — thêm/ẩn widget.
- **Cài đặt** (modal): Tài khoản, Premium, Chung, Pomodoro Timer, Dự án, Giao diện, Giới thiệu.
- **Báo cáo** (toàn màn hình): 6 thẻ tổng; Bản ghi Pomodoro (lưới ngày × giờ); Thời gian tập trung (Ngày/Tuần/Tháng/Năm, donut theo task/dự án/nhãn); Phân bố thời gian dự án; Mục tiêu thời gian tập trung (lịch tháng, mục tiêu giờ/ngày); Biểu đồ thời gian tập trung; Biểu đồ task.
- **iPhone**: cùng chức năng, bố cục 1 cột: tab dưới (Task, Timer, Báo cáo, Cài đặt), danh sách → chi tiết dạng sheet.

## 3. Mô hình dữ liệu

Mọi bản ghi đồng bộ có: `id` (UUID), `updatedAt` (ms, đồng hồ lai), `deleted` (tombstone), `dirty` (chưa đẩy lên server, chỉ cục bộ).

- **Project**: name, color, order, folderId?, hidden (đã "hoàn thành" dự án), isDefault
- **Folder**: name, order, collapsed
- **Tag**: name, color, order
- **Task**: projectId, name, note, priority(0 none/1 low/2 medium/3 high), estimatedPomodoros, pomodoroLength? (phút, ghi đè), dueDate? (ngày), isToday (thêm vào "Task hôm nay"), reminderAt?, repeat? {unit: day|week|month|year, every, weekdays[]}, tagIds[], order, completed, completedAt?, createdAt, repeatSeriesId?
- **Subtask**: taskId, name, completed, order
- **Pomodoro** (bản ghi tập trung): taskId?, subtaskId?, projectId?, start, end, duration (giây), manual (thêm tay), kind: countdown|stopwatch
- **Settings** (một bản ghi đồng bộ): độ dài pomodoro/nghỉ ngắn/nghỉ dài, số pomodoro trước nghỉ dài, tự bắt đầu pomodoro/nghỉ, tắt nghỉ, âm báo (focus/break), âm lượng, âm nền + âm lượng, chế độ timer, dark mode (sáng/tối/tự động), theme màu, nền timer, âm khi hoàn thành task, thêm task mới lên đầu, bật/tắt tính năng (Xếp hạng/Rừng/Nhóm), hiển thị danh sách thông minh, mục tiêu giờ/ngày, widget timer.
- Cục bộ, không đồng bộ: trạng thái timer đang chạy, kích thước cửa sổ, tài khoản/token.

## 4. Luồng nghiệp vụ chính

### 4.1 Task
- Thêm task từ danh sách hiện tại: thuộc dự án đang xem (hoặc dự án mặc định "Tasks"); nếu đang ở "Hôm nay" → `dueDate = hôm nay`; "Ngày mai" → ngày mai; v.v. Ước tính pomodoro chọn bằng các chấm.
- Hoàn thành task: phát âm (nếu bật), chuyển xuống nhóm "đã hoàn thành"; nếu task lặp lại → tạo task kế tiếp với `dueDate` tiếp theo, giữ nguyên tên/dự án/ước tính/nhãn/subtask (chưa hoàn thành).
- Xoá task lặp lại: hỏi *Xoá task hiện tại* (sinh task kế tiếp) hoặc *Xoá tất cả task tiếp theo*.
- Menu chuột phải task: Hoàn thành, Bắt đầu tính giờ, Ước tính pomodoro, Thêm/Bỏ "Task hôm nay", Hạn hôm nay/ngày mai/tuỳ chọn, Ưu tiên, Chuyển dự án, Xoá.
- Sắp xếp: theo dự án, theo ưu tiên, theo hạn, tuỳ chỉnh (kéo thả).
- Tìm kiếm toàn bộ task theo tên/ghi chú.

### 4.2 Danh sách thông minh
| Danh sách | Điều kiện |
|---|---|
| Hôm nay | chưa xong & (dueDate ≤ hôm nay hoặc isToday) |
| Ngày mai | dueDate = ngày mai |
| Tuần này | dueDate trong tuần hiện tại (đến hết CN) |
| 7 ngày tới | hôm nay ≤ dueDate < hôm nay+7 |
| Quá hạn | dueDate < hôm nay & chưa xong |
| Đã lên kế hoạch | có dueDate |
| Một ngày nào đó | không có dueDate |
| Ưu tiên cao/TB/thấp | theo priority |
| Tất cả | mọi task chưa xong |
| Đã hoàn thành | completed, nhóm theo ngày hoàn thành |
| Nhãn | task chứa nhãn |

Thống kê ở đầu danh sách = tổng ước tính (pomodoro × độ dài) của task chưa xong, số task chưa xong, thời gian tập trung đã dùng hôm nay của các task, số task đã xong.

### 4.3 Timer Pomodoro
Trạng thái: `idle → work → (pause ↔ work) → workDone → break(short|long) → idle/work`.
- Đếm ngược: độ dài = `task.pomodoroLength ?? settings.pomodoroLength`. Hết giờ → lưu bản ghi Pomodoro, phát âm báo focus, thông báo "Pomodoro đã kết thúc, nghỉ thôi!", rồi bắt đầu nghỉ (tự động nếu bật, nếu "tắt nghỉ" thì bỏ qua). Sau mỗi N pomodoro → nghỉ dài.
- Hết nghỉ → âm báo nghỉ, thông báo "Hết giờ nghỉ…"; tự bắt đầu pomodoro mới nếu bật.
- Dừng giữa chừng: hỏi xác nhận; thời gian < 1 phút không ghi; ngược lại không ghi (bản gốc: dừng = huỷ pomodoro).
- Chế độ đếm lên (stopwatch): chạy từ 00:00 tới khi bấm Done → ghi bản ghi; mỗi khi vượt bội số độ dài pomodoro thì báo "Bạn đã tập trung {x}".
- Thời gian dựa trên mốc tuyệt đối (start timestamp) → không trôi khi tab ngủ; khôi phục sau khi khởi động lại.
- Âm nền phát trong lúc focus; tạm dừng khi pause/break.
- Taskbar progress (Windows) và thông báo hệ thống qua bridge.

### 4.4 Báo cáo
Tính từ bảng Pomodoro + Task. Tuần bắt đầu Thứ Hai.

### 4.5 Đồng bộ & offline
- Ứng dụng luôn đọc/ghi cục bộ (IndexedDB) → hoạt động offline hoàn toàn.
- Khi đăng nhập: đẩy các bản ghi `dirty` lên `/sync/push`, kéo thay đổi từ `/sync/pull?since=cursor`; xung đột: **last-writer-wins theo `updatedAt`** cho từng bản ghi; xoá = tombstone.
- Đồng bộ tự động: khi khởi động, khi mạng trở lại, 5 s sau mỗi thay đổi, và mỗi 60 s; nút "Đồng bộ ngay".
- Đăng xuất khi còn dữ liệu chưa đồng bộ → cảnh báo.
- Server tự host (Node 24, `node:sqlite`), không dùng backend gốc.

### 4.6 Premium
Các tính năng Premium của bản gốc (đồng bộ, sao lưu đám mây, báo cáo chi tiết, không giới hạn dự án, nhãn, thư mục, pomodoro riêng cho task, lịch sử, thêm/sửa bản ghi tay, lặp lại, nhắc nhở, tuỳ biến timer, âm thanh, theme) đều được **lập trình đầy đủ**. Lớp `entitlements` giữ chỗ cho cơ chế cấp quyền; ở giai đoạn này mặc định mở khoá (không tích hợp cổng thanh toán của bên thứ ba).

### 4.7 Xã hội (cần server)
- **Rừng**: nắng sinh ra: pomodoro 25 phút = 25 g (theo phút), task = 5 g, đăng nhập lần đầu trong ngày = 30 g, chuỗi N ngày = N×6 g (N ≤ 80). Nắng thu được sau 24 h, biến mất nếu không thu trong 24 h tiếp theo, tối đa 800 g/ngày; cây lớn qua 12 cấp.
- **Xếp hạng**: thời gian tập trung 30 ngày / toàn thời gian, không tính bản ghi thêm tay, cập nhật mỗi giờ.
- **Nhóm**: tạo (tên, mô tả, riêng tư), mã nhóm để tham gia, tối đa 3 nhóm/người, thành viên + thời gian tập trung hôm nay/tuần, trạng thái "Đang tập trung…", tin nhắn + trả lời, trưởng nhóm sửa/xoá thành viên.
