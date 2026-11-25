# Pomotask

To-do list + Pomodoro timer, functionally equivalent to Focus To-Do 7.1.0, built from scratch.
Vietnamese UI. Works fully **offline** and syncs through **your own free Cloudflare backend**.

- **Windows**: Electron app (tray, notifications, taskbar progress), installer `.exe`
- **iPhone**: home-screen web app (Safari → Add to Home Screen) – no Mac or paid Apple account needed;
  timer/reminder alerts arrive as Web Push from the backend even when the app is closed
- **Backend**: Cloudflare Workers + D1 (free tier) – sync with field-level merge, account,
  password reset, push scheduling, forest, rankings, groups; also serves the web app

No proprietary code, images, sounds, fonts or backend of the reference app are used.

- **Cài đặt cho riêng bạn (tiếng Việt): [docs/DEPLOY.md](docs/DEPLOY.md)**
- Specification: [docs/SPEC.md](docs/SPEC.md) · Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Requirements

Node.js 24+, Windows. A free Cloudflare account for deployment.

## Develop

```powershell
npm install
npm run dev:api        # Worker + local D1 + built app on http://localhost:8787
npm run dev            # UI with hot reload on http://localhost:5173 (talks to :8787/api)
```

## Test

```powershell
npm test               # core logic, 2-device sync integration, Worker API, Web Push crypto
npm run typecheck
npm run e2e -w client  # UI tests in Microsoft Edge (Playwright)
```

## Deploy / build

```powershell
npx wrangler login     # once
npm run deploy         # creates D1, secrets, migrations, builds and deploys
$env:VITE_SYNC_URL="https://pomotask.<you>.workers.dev/api"; npm run dist:win   # Windows installer
```

The `client/ios` Capacitor project is kept for a possible native build later (needs a Mac or cloud macOS).
