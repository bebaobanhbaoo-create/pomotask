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

Cùng địa chỉ và khoá, thêm ở `Plugins → + → Add custom MCP server`. Lưu ý **thao tác ghi (tạo việc) cần gói Business, Enterprise hoặc Edu**; gói Plus và Pro có thể chỉ đọc được. Nếu chỉ đọc, ChatGPT vẫn xem được việc của bạn và đề xuất kế hoạch, nhưng bạn phải tự dán vào ô Nhập lịch.

## Trợ lý làm được gì

| Công cụ | Việc | Đọc hay ghi |
|---|---|---|
| `get_context` | Tóm tắt: việc đang mở, quá hạn, đến hạn hôm nay, dự án, nhãn, thống kê tập trung, cài đặt đồng hồ | Đọc |
| `list_tasks` | Liệt kê việc theo dự án, theo ngày, có kèm việc đã xong hay không | Đọc |
| `list_projects` | Danh sách dự án và nhãn, kèm số việc đang mở | Đọc |
| `create_tasks` | Tạo hoặc cập nhật việc từ một kế hoạch | Ghi |
| `complete_task` | Đánh dấu hoàn thành | Ghi |
| `delete_task` | Xoá việc | Ghi |

## An toàn

- **Bạn duyệt từng thao tác.** Claude hỏi trước mỗi lần gọi công cụ, bạn bấm đồng ý mới chạy.
- **Khoá chỉ lưu dạng băm.** Lộ cơ sở dữ liệu cũng không dùng lại được khoá.
- **Thu hồi bất cứ lúc nào** trong Cài đặt. Tối đa 5 khoá một tài khoản.
- **Kế hoạch do AI gửi đi qua đúng bộ kiểm tra của phần nhập JSON**: sai định dạng thì bị bỏ qua và báo lỗi, không ghi nửa vời.
- **Không nhân bản.** Việc trùng tên + dự án + ngày với một việc đang mở sẽ được cập nhật chứ không tạo mới, nên gửi lại cùng một kế hoạch vẫn an toàn.
- Mỗi lần gọi tạo tối đa **60 việc**.

## Kỹ thuật

- Giao thức: MCP **2025-11-25**, Streamable HTTP, không trạng thái (không cấp `Mcp-Session-Id`).
- Endpoint: `POST /mcp`. `GET` và `DELETE` trả 405.
- Chỉ chấp nhận `Origin` của chính app, để chặn tấn công DNS rebinding từ trình duyệt; máy chủ gọi máy chủ thì không gửi `Origin`.
- Mã nguồn: [worker/src/mcp.ts](../worker/src/mcp.ts); kiểm thử: [worker/test/mcp.test.ts](../worker/test/mcp.test.ts).
