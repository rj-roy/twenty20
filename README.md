# 20·20·20 — Eye Break Timer

A calm timer for the **20-20-20 rule**: every **20 minutes**, look at something
**20 feet (6 m)** away for **20 seconds**.

One small project that runs three ways — an installable **PWA** on Linux,
Windows and Android, plus a **Chrome/Edge extension** with background-accurate
desktop reminders. No accounts, no tracking, no network calls, works offline.

| PWA desktop | PWA phone |
| --- | --- |
| ![Desktop preview](preview-desktop.png) | ![Mobile preview](preview-mobile.png) |

| Extension popup | Extension options |
| --- | --- |
| ![Extension popup](extension/preview-popup.png) | ![Extension options](extension/preview-options.png) |

```
┌─────────────────────────────┐
│          20:00              │   Focus:  20 minutes
│      (progress ring)        │   Break:  20 seconds
│   “Look 20 feet away”       │   Alerts: notification / sound / both
└─────────────────────────────┘
```

## Features

- Big, readable countdown with a depleting progress ring
- Focus phase → automatic 20-second “look away” break → next round
- **Alert mode you choose**: notify + sound, notification only, sound only, or silent
- Three built-in sounds (chime, bell, beeps) with volume control — generated in
  the browser, so there are no audio files
- Native system notifications (with vibration on Android) that open the app
- Auto-start next focus block, screen wake-lock, today’s round counter
- Adjustable durations (1–90 min focus, 5–120 s break)
- Installs to the home screen / app menu and works offline (PWA)
- **Chrome/Edge extension**: toolbar countdown badge, background timer engine,
  notifications with Pause/Skip actions, keyboard shortcuts
- Remembers settings and rounds locally
- Keyboard: `Space` start/pause, `R` reset, `S` skip (PWA); suggested
  `Alt+Shift+E` / `Alt+Shift+X` in the extension

## Run it

You need Python 3 (already on most Linux/macOS systems; on Windows install it
from python.org). No packages, no build step.

**Linux**

```bash
cd twenty20
./run.sh            # opens a standalone app window (Chrome/Chromium/Edge)
# or just:
python3 serve.py --open
```

**Windows**

Double-click `run.bat`, or in a terminal:

```bat
python serve.py --open
```

**Android / any device on your Wi-Fi**

Run `python3 serve.py` on your computer and open `http://<your-ip>:8080/` on the
phone. The timer works, but install + notifications on Android need HTTPS (see
below), so the recommended route is to host the folder on a static host.

## Install as an app

Open the served URL in a browser that supports installation:

| Platform | How |
| --- | --- |
| **Linux / Windows** | Chrome/Edge: “Install app” button in the header, or the install icon in the address bar. A standalone window is added to your app menu. |
| **Android** | Chrome: menu → **Add to Home screen / Install app**. Launches full-screen without browser chrome. |
| Desktop Chrome | Also supports `--app` mode automatically via `run.sh`. |

## Browser extension (Chrome / Edge)

The `extension/` folder is a Manifest V3 add-on that needs no hosting — install
it unpacked once and it lives in the toolbar.

**Install**

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the `twenty20/extension` folder.
4. Pin **20·20·20** to the toolbar.

Click the toolbar icon to start a round. The badge shows **minutes left**
(green **seconds** during a break), and notifications include **Pause** and
**Skip** buttons. Everything else — durations, alert mode, sound/volume,
auto-start, today’s rounds — is in the extension’s **Options** page.

**Why use it on desktop?**

- No tab has to stay open: a hidden offscreen document runs the countdown
  precisely, and a deadline alarm restores the timer after a browser restart.
- Native notifications fire even when the browser is in the background.
- The toolbar badge counts down without opening anything.
- Shortcuts: suggested `Alt+Shift+E` start/pause and `Alt+Shift+X` skip. Chrome
  skips a suggestion if it conflicts with another extension; assign your own at
  `chrome://extensions/shortcuts`.

Permissions used: `alarms` (deadline recovery), `notifications`, `storage`
(settings/state), `offscreen` (background timer + chime). No network access and
no host permissions. Chrome/Edge only; the PWA covers Android and Firefox.

## Host it (needed for Android notifications + offline install)

Service workers, installation and the Notification API require a **secure
context** (`https://` or `localhost`). Any static host works — no server code.

- **Netlify Drop**: go to `app.netlify.com/drop` and drag the `twenty20` folder in. Done.
- **GitHub Pages**: push the folder to a repo → Settings → Pages → deploy from branch.
- **Cloudflare Pages / Vercel**: upload the folder as a static site.

Then open the HTTPS URL, install it, and allow notifications when asked.

## How notifications behave

- **Desktop (Linux/Windows):** notifications appear even if the app is in the
  background, as long as the browser/app is running. Browsers throttle hidden
  tabs, but the timer is deadline-based, so it self-corrects and alerts within
  about a minute of the moment.
- **Android:** allow notifications on first **Start**. Banners + vibration work
  while the installed app is open. Browsers pause background tabs, so for the
  most reliable 20-minute reminders keep the app open (the “Keep screen awake”
  option can help while you’re at the desk).

### Known limit (PWA on Android)

A web app cannot run a true background service on Android. If you need alerts
that always fire with the screen off / app closed, the next step is a thin
native wrapper (Capacitor + Android local notifications) reusing this exact UI.
Ask and I’ll scaffold it. On desktop, the extension above already solves this.

## Settings

PWA (stored in `localStorage`) and extension (stored in `chrome.storage.local`)
both remember:

- focus length, break length
- alert mode and sound + volume (with **Test alert**)
- auto-start next focus
- keep screen awake (PWA only)
- reset today’s round counter

## Project layout

```
twenty20/
├── index.html              # PWA shell
├── assets/
│   ├── styles.css          # theme, ring, settings sheet
│   └── app.js              # timer engine, alerts, settings
├── icons/                  # generated PNG icons
├── tools/make_icons.py     # regenerate PWA + extension icons (Pillow)
├── sw.js                   # offline cache + notification clicks
├── manifest.webmanifest    # PWA metadata
├── serve.py                # zero-dependency local server
├── run.sh                  # Linux launcher (app window)
├── run.bat                 # Windows launcher
│
├── extension/              # Chrome/Edge Manifest V3 add-on
│   ├── manifest.json
│   ├── background.js       # state, alarms, notifications, badge
│   ├── offscreen.html/js   # precise background timer + chime
│   ├── popup.html/js/css   # toolbar popup
│   ├── options.html/js/css # settings page
│   ├── lib/
│   │   ├── timer-core.js   # pure state machine (unit-tested)
│   │   └── store.js        # chrome.storage helpers
│   └── icons/
│
└── README.md
```

## Regenerate icons

```bash
python3 tools/make_icons.py
```

This writes both the PWA icons and the extension’s 16/32/48/128 px icons.

## Develop

**PWA:** edit files and reload — `serve.py` sends `no-store`, and the service
worker uses network-first. To test the offline cache, load once, then stop the
server and reload.

**Extension:** after changing files, open `chrome://extensions` and press the
reload button on the 20·20·20 card (the popup closes during the reload). For
automated checks, load it with Chrome’s DevTools protocol:

```bash
google-chrome --headless=new --enable-unsafe-extension-debugging \
  --remote-debugging-port=9222 about:blank
# then call Extensions.loadUnpacked({ path: ".../extension" }) over CDP
```
