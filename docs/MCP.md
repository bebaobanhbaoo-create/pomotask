# Nối trợ lý AI vào Pomotask (MCP)

Pomotask có sẵn một **MCP server** ngay trên máy chủ Cloudflare của bạn. Nối vào rồi thì bạn chat bình thường với Claude và bảo nó xem lịch, chia việc, đánh dấu xong — nó làm thẳng vào Pomotask.

**Dùng gói bạn đang trả hàng tháng, không tốn thêm tiền theo lượt.**

## Cắm vào Claude

1. Mở Pomotask → **Cài đặt → Tài khoản → Trợ lý AI (MCP)**. Phải đăng nhập trước.
2. Bấm **Tạo khoá**, sao chép ngay. Khoá chỉ hiện một lần.
3. Sao chép **địa chỉ máy chủ**, dạng `https://<tên>.workers.dev/mcp`.
4. Trong Claude: **Cài đặt → Connectors → thêm connector tuỳ chỉnh**, dán địa chỉ, rồi đặt khoá vào header:

```
Authorization: Bearer pmt_xxxxxxxx
```

Xong. Thử nói: *"Xem việc tuần này của tôi rồi chia nhỏ việc viết báo cáo quý 4 giúp."*

## Cắm vào ChatGPT

ChatGPT đã đổi giao diện trong năm 2026 nên đường đi tuỳ bản bạn đang dùng. Thử theo thứ tự:

1. **Bật Developer mode trước** (gói cá nhân bắt buộc): `Cài đặt → Apps & Connectors → Advanced`, hoặc `Cài đặt → Connectors → Advanced`. Không bật thì không thấy nút tạo connector. Gói công ty thì quản trị viên phải bật cho cả tổ chức.
2. Vào `Cài đặt → Apps & Connectors` (bản mới gọi là **Plugins**) → **Create** hoặc dấu **+** → *Add custom MCP server*.
3. Dán địa chỉ `https://<tên>.workers.dev/mcp`.
4. Phần **Authentication**:
   - Có mục **Token** hoặc **API key** thì chọn nó rồi dán khoá `pmt_...`. Đây là cách nên dùng.
   - **Chỉ có OAuth và None** thì chọn **None**, và dán địa chỉ kèm khoá:
     `https://<tên>.workers.dev/mcp/pmt_xxxxxxxx`
     Máy chủ cũng nhận khoá nằm trong đường dẫn hoặc ở dạng `?key=pmt_xxxxxxxx`.

**Đường dẫn chứa khoá kém an toàn hơn** vì địa chỉ dễ bị ghi vào nhật ký. Chỉ dùng khi ChatGPT không cho nhập token, và thu hồi ngay nếu lỡ chia sẻ màn hình hay dán nhầm.

**Quyền ghi**: tạo và sửa nhiệm vụ cần gói **Business, Enterprise hoặc Edu**. Gói Plus và Pro có thể chỉ đọc được — các nguồn nói khác nhau, bạn thử rồi sẽ rõ. Nếu chỉ đọc, ChatGPT vẫn xem được việc của bạn và đề xuất kế hoạch, bạn dán vào ô Nhập lịch trong Pomotask.

## Trợ lý làm được gì

Đủ mọi thao tác tổ chức công việc mà bạn làm được bằng tay trong app.

**Đọc**

| Công cụ | Việc |
|---|---|
| `get_context` | Việc đang mở, quá hạn, đến hạn hôm nay, dự án, thư mục, nhãn, thống kê tập trung, cài đặt |
| `focus_report` | Báo cáo tập trung đầy đủ — xem mục riêng bên dưới |
| `list_tasks` | Lọc theo dự án, nhãn, ngày, quá hạn, tìm theo chữ; trả kèm id |
| `list_structure` | Dự án (kèm thư mục, đường dẫn thư mục, màu, số việc đang mở), cây thư mục, nhãn, kèm id |
| `get_settings` | Toàn bộ cài đặt, kèm danh sách mục sửa được |

**Nhiệm vụ**

| Công cụ | Việc |
|---|---|
| `create_tasks` | Tạo nhiều việc một lượt; gửi kèm `id` thì sửa việc cũ |
| `update_task` | Sửa một việc: tên, ghi chú, dự án, hạn, giờ, số Pomodoro, ưu tiên, nhãn, ghim Hôm nay, xong hay chưa |
| `complete_task` | Đánh dấu xong; việc lặp tự sinh lần kế tiếp |
| `reopen_task` | Mở lại việc đã xong |
| `delete_tasks` | Xoá nhiều việc; việc lặp chọn xoá một lần hay cả chuỗi |
| `manage_subtask` | Thêm, đổi tên, tích, bỏ tích, xoá một nhiệm vụ con |

**Dự án, thư mục, nhãn**

| Công cụ | Việc |
|---|---|
| `manage_project` | Tạo, đổi tên, đổi màu, chuyển thư mục, đánh dấu hoàn thành (ẩn), khôi phục, xoá |
| `manage_folder` | Tạo (có thể đặt trong thư mục khác), đổi tên, chuyển sang thư mục khác, xoá |
| `manage_tag` | Tạo, đổi tên, đổi màu, xoá |
| `reorder` | Sắp lại thứ tự dự án, thư mục hoặc nhãn |

**Báo cáo tập trung**

| Công cụ | Việc |
|---|---|
| `focus_report` | Tổng giờ tập trung một ngày / tuần / tháng / năm hoặc khoảng ngày tự chọn; chia theo dự án, nhãn hoặc nhiệm vụ; số việc đã xong; từng ngày; so với kỳ trước; số ngày đạt mục tiêu |
| `focus_sessions` | Từng phiên một: bắt đầu lúc nào, dài bao lâu, thuộc việc nào |
| `log_focus` | Ghi tay một phiên đã tập trung ngoài app |
| `delete_focus` | Xoá một bản ghi sai |

**Thùng rác**

| Công cụ | Việc |
|---|---|
| `list_trash` | Những thứ đã xoá trong 30 ngày, mỗi lần xoá là một mục |
| `restore_trash` | Khôi phục một mục, kèm mọi thứ bị xoá cùng nó |
| `empty_trash` | Bỏ hẳn một mục hoặc dọn sạch; sau đó không lấy lại được |

**Cài đặt**

| Công cụ | Việc |
|---|---|
| `update_settings` | Độ dài Pomodoro và giờ nghỉ, mục tiêu ngày, tự động chạy tiếp, hạn mặc định, cách sắp xếp, kiểu đồng hồ, giao diện sáng tối, chế độ nghiêm ngặt, độ khó nuôi pet, bật tắt tính năng |

Cài đặt riêng của từng máy (taskbar Windows, khởi động cùng máy, âm thanh) **cố tình không cho sửa từ xa**, vì chúng thuộc về máy chứ không thuộc tài khoản.

## An toàn

- **Bạn duyệt từng thao tác.** Claude hỏi trước mỗi lần gọi công cụ, bạn bấm đồng ý mới chạy.
- **Khoá chỉ lưu dạng băm.** Lộ cơ sở dữ liệu cũng không dùng lại được khoá.
- **Thu hồi bất cứ lúc nào** trong Cài đặt. Tối đa 5 khoá một tài khoản.
- **Kế hoạch do AI gửi đi qua đúng bộ kiểm tra của phần nhập JSON**: sai định dạng thì bị bỏ qua và báo lỗi, không ghi nửa vời.
- **Xoá đi kèm đúng như trong app**: xoá dự án thì mất luôn việc bên trong, **xoá thư mục thì mất cả thư mục con, dự án trong đó và việc của những dự án đó**, xoá nhãn thì việc vẫn còn. Dự án cuối cùng không xoá được, giống hệt app.
- **Xoá là vào thùng rác**, giữ 30 ngày. Mỗi lần xoá là một mục, nên khôi phục một lần là cả nhánh quay lại. Dọn thùng rác thì máy nào cũng vẫn biết là đã xoá, chỉ là không lấy lại được nữa.
- **Thư mục lồng nhau** được; một thư mục không thể chuyển vào chính nó hay vào thư mục con của nó.
- **Không nhân bản.** Việc trùng tên + dự án + ngày với một việc đang mở sẽ được cập nhật chứ không tạo mới, nên gửi lại cùng một kế hoạch vẫn an toàn.
- Mỗi lần gọi tạo tối đa **60 việc**.
- **Hẹn giờ vẫn nằm ở máy**: `log_focus` chỉ ghi lại phiên đã xong, không bật hay tắt đồng hồ đang chạy trên máy bạn.
- **Giờ tính theo Asia/Ho_Chi_Minh**, không theo giờ máy chủ. Máy chủ chạy giờ UTC nên nếu không quy đổi, "hôm nay" và "09:00" sẽ lệch 7 tiếng.

## Kỹ thuật

- Giao thức: MCP **2025-11-25**, Streamable HTTP, không trạng thái (không cấp `Mcp-Session-Id`).
- Endpoint: `POST /mcp`. `GET` và `DELETE` trả 405. Khoá đọc từ header `Authorization: Bearer`, hoặc `?key=`, hoặc đoạn cuối đường dẫn `/mcp/<khoá>` cho client không cho đặt header.
- Chỉ chấp nhận `Origin` của chính app, để chặn tấn công DNS rebinding từ trình duyệt; máy chủ gọi máy chủ thì không gửi `Origin`.
- Mã nguồn: [worker/src/mcp.ts](../worker/src/mcp.ts); kiểm thử: [worker/test/mcp.test.ts](../worker/test/mcp.test.ts).
