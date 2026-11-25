# Pomotask

To-do list + Pomodoro timer, functionally equivalent to Focus To-Do 7.1.0 (phase 1),
built from scratch. Runs on **Windows** (Electron) and **iPhone** (Capacitor), works fully
**offline**, and syncs through a **self-hosted server**.

No proprietary code, images, sounds, fonts or backend of the reference app are used:
sounds are synthesized with Web Audio, icons come from Lucide (MIT), timer backgrounds
are CSS gradients, and the sync server is our own.

- Specification: [docs/SPEC.md](docs/SPEC.md)
- Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Requirements

- Node.js **24+** (the server uses the built-in `node:sqlite`)
- Windows build: nothing else
- iPhone build: a Mac with Xcode 16+ (Apple does not allow building iOS apps on Windows)

## Quick start

```powershell
npm install
npm run dev:server     # sync server on http://localhost:8787
npm run dev            # web UI on http://localhost:5173
```

## Tests

```powershell
npm test               # core logic + 2-device sync integration (client) and API tests (server)
npm run typecheck
```

## Windows app

```powershell
npm run desktop        # build and run in Electron
npm run dist:win       # build the installer → client/release/Pomotask Setup x.y.z.exe
```

Closing the window keeps the app in the system tray (like the reference app);
use the tray menu → Quit to exit.

## iPhone app

On a Mac, after `npm install`:

```bash
cd client
npm run ios:sync       # build web assets + update the Xcode project
npx cap open ios       # opens Xcode → pick your team → Run on device
```

Notes:
- Timer end and task reminders are delivered as local notifications, so they work while the app is suspended.
- Without a Mac you can still use the app on iPhone as a PWA: host `client/dist` over HTTPS and "Add to Home Screen" in Safari.

## Sync server

```powershell
cd server
$env:PORT=8787; $env:DATA_DIR="D:\pomotask-data"; npm start
```

- Data lives in `DATA_DIR/pomotask.db` (SQLite); a token secret is generated in `DATA_DIR/secret` on first run (or set `TOKEN_SECRET`).
- Password-reset emails: set `SMTP_URL` (e.g. `smtps://user:pass@smtp.example.com:465`), `MAIL_FROM` and `PUBLIC_URL` (the server's public address, used in the emailed link). Without `SMTP_URL` the email is printed to the server console.
- Put it behind HTTPS (e.g. Caddy/nginx) for real use. The iPhone app may only use plain HTTP for local-network addresses.
- In the app: **Sign In → Sync server** to point a device to your server URL.

Sync is offline-first: every change is written to the device first and pushed when online
(on change, every 60 s, when the network returns). Conflicts resolve per record by last-writer-wins.

## Phase-1 notes

- All Premium features are implemented and unlocked (no payment integration).
- Features that only exist in newer Focus To-Do releases (Strict mode, widgets, Live Activities, Apple Watch, app blocking…) are listed in the spec's backlog for phase 2.
