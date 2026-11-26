# Cài Pomotask cho riêng bạn – miễn phí (Windows + iPhone)

Toàn bộ chạy trên **gói miễn phí của Cloudflare**. Không cần máy Mac, không cần tài khoản Apple trả phí, không cần bật máy tính 24/7.

```
iPhone (app trên màn hình chính)  ─┐
                                   ├──►  https://pomotask.<tên-bạn>.workers.dev
Windows (bản cài .exe)            ─┘        ├─ giao diện web (cài lên iPhone)
                                            ├─ /api  đồng bộ, tài khoản
                                            ├─ D1 (SQLite) lưu dữ liệu
                                            └─ mỗi phút gửi thông báo đẩy (hết giờ, nhắc việc)
```

Dữ liệu luôn lưu trên từng máy trước (dùng được khi mất mạng), có mạng thì tự đồng bộ.

## Bước 1 – Tạo tài khoản Cloudflare (1 lần)

1. Vào <https://dash.cloudflare.com/sign-up> và đăng ký bằng email.
2. Xác nhận email.

## Bước 2 – Deploy (1 lệnh)

Mở PowerShell trong thư mục dự án `D:\todo`:

```powershell
npm install
```

```powershell
npx wrangler login
```

Trình duyệt sẽ mở ra, bấm **Allow** để cho phép. Sau đó chạy:

```powershell
npm run deploy
```

Script sẽ tự làm hết: tạo database D1, tạo khoá bảo mật và khoá thông báo, tạo bảng, build app và đưa lên Cloudflare. Cuối cùng nó in ra địa chỉ, ví dụ:

```
App (iPhone: ...):            https://pomotask.ten-ban.workers.dev
Sync server for Windows app:  https://pomotask.ten-ban.workers.dev/api
```

> Giữ lại file `worker\.deploy-secrets.json` (đã được git bỏ qua). Nếu mất file này, lần deploy sau sẽ tạo khoá mới: bạn bị đăng xuất và phải bật lại thông báo trên iPhone.

**Cập nhật** sau khi sửa mã: chạy lại `npm run deploy`.

## Bước 3 – Cài lên iPhone

1. Mở **Safari** (bắt buộc là Safari) và vào địa chỉ app ở trên.
2. Bấm nút **Chia sẻ** → **Thêm vào MH chính** → **Thêm**.
3. Mở **Pomotask** từ màn hình chính, sau đó **Đăng nhập | Đăng ký** để tạo tài khoản.
4. Vào **Cài đặt → Chung → Thông báo khi app chạy nền**, bật lên và bấm **Cho phép**.
   Từ giờ, hết giờ Pomodoro hoặc đến giờ nhắc việc, iPhone sẽ báo kể cả khi đã thoát app.

Yêu cầu iOS 16.4 trở lên. App tự cập nhật mỗi khi bạn deploy bản mới.

## Bước 4 – Cài lên Windows

Build bản cài trỏ sẵn tới server của bạn (thay địa chỉ bằng địa chỉ thật):

```powershell
$env:VITE_SYNC_URL="https://pomotask.ten-ban.workers.dev/api"; npm run dist:win
```

File cài nằm ở `client\release\Pomotask Setup 0.3.0.exe`. Cài xong thì đăng nhập **cùng tài khoản** với iPhone.
(Nếu dùng bản cài cũ: **Đăng nhập → Máy chủ đồng bộ**, rồi dán địa chỉ `/api` vào.)

Muốn bản Windows tự báo khi có phiên bản mới: đưa file `.exe` lên đâu đó (ví dụ Google Drive), rồi điền `DESKTOP_VERSION` và `DESKTOP_DOWNLOAD_URL` trong `worker/wrangler.toml` và chạy `npm run deploy`.

## Tuỳ chọn – Email quên mật khẩu

Mặc định email đặt lại mật khẩu chỉ được ghi vào log (xem bằng `npx wrangler tail --cwd worker`). Muốn nhận email thật (miễn phí):

1. Đăng ký <https://resend.com> **bằng chính email bạn dùng cho Pomotask**, rồi tạo API key.
2. Chạy:

```powershell
npx wrangler secret put RESEND_API_KEY --cwd worker
```

Khi chưa có tên miền riêng, Resend chỉ gửi được tới email của chính tài khoản Resend. Với một người dùng thì như vậy là đủ.

## Giới hạn gói miễn phí (thừa cho một người)

| Thành phần | Giới hạn miễn phí |
|---|---|
| Workers | 100.000 request/ngày |
| D1 | 5 GB lưu trữ, mỗi DB tối đa 500 MB; vượt hạn mức đọc/ghi trong ngày thì bị chặn đến hết ngày (không bị tính tiền) |
| Sao lưu | D1 Time Travel: khôi phục về bất kỳ thời điểm nào trong 7 ngày gần nhất (`npx wrangler d1 time-travel --help`) |
| Cron | Chạy mỗi phút để gửi thông báo đúng giờ |

## Chạy thử trên máy (không cần Cloudflare)

```powershell
npm run dev:api
```

Mở <http://localhost:8787>. Lệnh này dùng môi trường Cloudflare giả lập trên máy, kèm D1 cục bộ.
