# Kiến trúc

```
client/                       React 18 + TypeScript + Vite – một mã nguồn cho Windows (Electron) và iPhone (web app)
  src/core/                   Logic thuần, có unit test; dùng chung với worker/
    types.ts                  Mô hình dữ liệu (id, updatedAt, deleted, dirty, _ft)
    merge.ts                  Hợp nhất last-writer-wins theo TỪNG TRƯỜNG
    lists.ts / repeat.ts      Danh sách thông minh, sắp xếp, lặp lại
    timer.ts                  Máy trạng thái Pomodoro theo mốc thời gian tuyệt đối
    reports.ts / forest.ts    Báo cáo; ánh nắng có sổ cái + ID cố định (hợp nhất không trùng/mất)
  src/data/                   IndexedDB (Dexie) → store RAM (zustand) → sync.ts / api.ts
  src/timer/timerStore.ts     Chạy timer, ghi bản ghi (ID cố định pomo-<start>), chia sẻ timer giữa máy
  src/platform/               bridge.ts (Electron/Capacitor/web), webpush.ts (đăng ký & hẹn push)
  src/ui/                     Màn hình, cảm ứng (touch.ts), lịch, báo cáo, cài đặt…
  public/sw.js                Service worker: cache offline + nhận Web Push
  electron/                   Vỏ Windows
  e2e/                        Kiểm thử giao diện (Playwright + Edge)
worker/                       Cloudflare Worker (API dưới /api) + D1 + Static Assets (giao diện)
  src/app.ts                  Định tuyến & mọi endpoint
  src/crypto.ts               PBKDF2, token HMAC (WebCrypto)
  src/push.ts                 Web Push: VAPID (RFC 8292) + mã hoá aes128gcm (RFC 8291)
  src/cron.ts                 Mỗi phút: gửi push đến hạn đúng giây; hằng ngày: dọn tombstone
  migrations/                 Schema D1
  test/                       D1 giả lập trên node:sqlite + kiểm thử API, push
scripts/deploy.mjs            Deploy một lệnh (tạo D1, secrets, migrate, build, deploy)
```

## Đồng bộ
1. Mọi ghi diễn ra cục bộ trước: `put` ghi `updatedAt`, `_ft[trường] = thời điểm sửa`, `dirty = 1`.
2. `/api/sync` nhận các bản ghi dirty + `since`; server hợp nhất từng trường với bản đang lưu, tăng `seq` trong cùng một batch nguyên tử, rồi trả mọi bản ghi có `seq > since`.
3. Client hợp nhất từng trường với bản cục bộ; bản ghi vẫn dirty nếu còn trường mới hơn server.
4. Xoá = tombstone. Tombstone cũ hơn 180 ngày bị dọn; `purged_before` chặn thiết bị offline lâu đẩy lại bản ghi đã xoá.
5. Rừng: server hợp nhất (hợp các drop và sổ cái) rồi trả lại kết quả.
6. Timer đang chạy: `/api/timer`, last-writer-wins, các máy hỏi lại mỗi 10 giây khi đang mở.

## Thông báo
- Windows (Electron): thông báo hệ thống do app tự phát (app chạy nền ở khay).
- iPhone (web app): JS bị dừng khi chạy nền, nên app gửi lịch lên `/api/push/jobs` (khoá `timer`, `rem:<id>`). Cron mỗi phút lấy các job đến hạn trong phút tới, chờ đúng thời điểm rồi gửi Web Push.

## Kiểm thử
- `client/src/core/core.test.ts`: logic lõi, hợp nhất, rừng
- `client/src/data/sync.test.ts`: 2 thiết bị offline ↔ Worker thật (D1 giả lập)
- `worker/test/*.test.ts`: auth, chặn dò mật khẩu, đặt lại mật khẩu, sync, rừng, timer, nhóm, push (giải mã theo RFC)
- `client/e2e/*.spec.ts`: giao diện trong Edge
