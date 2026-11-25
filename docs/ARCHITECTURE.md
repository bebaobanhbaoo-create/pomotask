# Kiến trúc

```
client/                       React 18 + TypeScript + Vite (một mã nguồn cho Windows, iPhone, web/PWA)
  src/core/                   Logic thuần, không phụ thuộc UI/DB — có unit test
    types.ts                  Mô hình dữ liệu (mọi bản ghi: id, updatedAt, deleted, dirty)
    lists.ts                  Danh sách thông minh, thống kê đầu danh sách, sắp xếp
    repeat.ts                 Tính ngày lặp kế tiếp
    timer.ts                  Máy trạng thái Pomodoro theo mốc thời gian tuyệt đối
    reports.ts                Báo cáo, biểu đồ, mục tiêu
    forest.ts                 Luật ánh nắng / cây
  src/data/
    db.ts                     IndexedDB (Dexie)
    store.ts                  Bản sao trong RAM (zustand) — mọi ghi: DB trước, store sau; LWW khi nhận từ server
    actions.ts                Thao tác nghiệp vụ (tạo/hoàn thành/xoá task, lặp lại, dự án, nhãn, thư mục…)
    sync.ts / api.ts          Đồng bộ một vòng (push dirty + pull từ cursor), tài khoản
  src/timer/timerStore.ts     Chạy máy trạng thái: ghi bản ghi, âm báo, âm nền, thông báo, taskbar
  src/audio/sounds.ts         Âm báo & âm nền tổng hợp bằng Web Audio
  src/platform/bridge.ts      Trừu tượng nền tảng: Electron / Capacitor iOS / trình duyệt
  src/ui/                     Màn hình & thành phần
  electron/                   Vỏ Windows: khay, single-instance, thông báo, tiến trình taskbar
  ios/                        Dự án Xcode (Capacitor, Swift Package Manager)
server/                       Node 24, node:http + node:sqlite, không phụ thuộc ngoài
  src/app.ts                  Auth (scrypt + token HMAC), /sync, rừng, xếp hạng, nhóm, tin nhắn
```

## Luồng dữ liệu
1. UI gọi `actions.*` → `store.put` ghi IndexedDB với `updatedAt = stamp()` và `dirty = 1` → cập nhật store → UI render lại.
2. `sync.ts` (3 s sau thay đổi, 60 s/lần, khi online, khi mở lại app) gửi mọi bản ghi `dirty` lên `/sync` kèm `since`.
3. Server áp dụng LWW theo `updatedAt`, tăng `seq` cho từng bản ghi được chấp nhận, trả mọi bản ghi có `seq > since`.
4. Client đánh dấu sạch các bản ghi đã gửi (nếu chưa bị sửa tiếp), áp dụng bản ghi nhận được theo LWW, lưu `cursor`.
5. Xoá là tombstone (`deleted = true`) để lan truyền sang thiết bị khác.

## Timer
Trạng thái gồm `segmentStart` + `accumulated` (giây) nên thời gian không trôi khi tab ngủ, app bị treo nền
trên iOS hay khởi động lại. `tick()` có thể vượt nhiều mốc một lúc (hết pomodoro → nghỉ tự động → hết nghỉ).
Trên iOS, thời điểm kết thúc pha được đặt trước bằng local notification.

## Kiểm thử
- `client/src/core/core.test.ts` — logic lõi (ngày, lặp lại, danh sách, timer, báo cáo, rừng)
- `client/src/data/sync.test.ts` — tích hợp 2 thiết bị offline ↔ server thật
- `server/test/api.test.ts` — auth, đồng bộ LWW, cách ly người dùng, nhóm, xếp hạng, xoá tài khoản
