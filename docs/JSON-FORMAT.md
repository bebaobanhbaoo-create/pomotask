# Định dạng JSON của Pomotask (v1)

Dùng để **xuất** dữ liệu cho người khác/AI đọc ngữ cảnh, và **nhập** lịch do người khác/AI lập.
Trong app: Cài đặt → Dữ liệu (JSON). Nút "Sao chép hướng dẫn" chép sẵn đoạn dưới đây kèm ngày hôm nay.

## Nhập (tối thiểu)

```json
{
  "format": "pomotask",
  "version": 1,
  "tasks": [
    { "title": "Viết báo cáo quý", "project": "Công việc", "due": "2026-11-27", "start": "09:00",
      "pomodoros": 4, "priority": "high", "tags": ["Quan trọng"],
      "subtasks": [{ "title": "Tổng hợp số liệu" }, "Vẽ biểu đồ"] },
    { "title": "Ôn tiếng Anh", "project": "Học tập", "due": "tomorrow", "start": "20:00",
      "pomodoros": 2, "repeat": { "unit": "day", "every": 1 } }
  ]
}
```

| Trường | Ý nghĩa |
|---|---|
| `title` | Tên nhiệm vụ (bắt buộc, trừ khi có `id`) |
| `id` | Giữ nguyên `id` từ file xuất để **sửa** nhiệm vụ đó; bỏ đi để tạo mới |
| `project` | Tên dự án — tự tạo nếu chưa có; bỏ trống = dự án mặc định |
| `due` | `YYYY-MM-DD`, `today` hoặc `tomorrow`; `null` để bỏ ngày |
| `start` | `HH:MM` giờ bắt đầu trong ngày `due` (hiện trên lịch ngày, nhắc việc lúc đó) |
| `reminder` | `YYYY-MM-DDTHH:MM` nhắc việc lúc khác (ưu tiên hơn `start`) |
| `pomodoros` | Số Pomodoro ước tính (0–100) |
| `pomodoroMinutes` | Độ dài Pomodoro riêng cho nhiệm vụ (phút) |
| `priority` | `none` / `low` / `medium` / `high` |
| `tags` | Danh sách tên nhãn — tự tạo nếu chưa có |
| `note` | Ghi chú |
| `subtasks` | Danh sách `{ "title", "done"? }` hoặc chuỗi; **thay** danh sách nhiệm vụ con hiện có (giữ lại mục trùng tên) |
| `repeat` | `{ "unit": "day|week|month|year", "every": 1, "weekdays": ["mon","fri"] }` hoặc `"daily"`, `"weekly"`… ; `null` để tắt |
| `today` | `true` = ghim vào "Hôm nay" |
| `done` | `true` = đánh dấu hoàn thành |

Quy tắc khớp: có `id` → cập nhật nhiệm vụ đó; không có `id` nhưng trùng **tên + dự án + ngày** với nhiệm vụ chưa xong → cập nhật; còn lại → tạo mới. Chỉ các trường có mặt mới được thay đổi. Mục lỗi bị bỏ qua và được liệt kê khi bấm "Kiểm tra".

## Xuất

Có thêm: `exportedAt`, `timezone`, `about` (giải thích cho người đọc), `settings` (độ dài Pomodoro, mục tiêu ngày), `summary` (số việc mở/quá hạn/hôm nay, phút tập trung hôm nay/7 ngày), `projects`, `tags`, và mỗi nhiệm vụ có `createdAt`, `completedAt`, `focusMinutes`; `focusSessions` là lịch sử từng phiên tập trung.
