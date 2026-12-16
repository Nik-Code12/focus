# Focus

> [!NOTE]
> **Status: In Active Development** — Focus is still a work in progress. Features, UI details, and local data structures may continue to evolve as development continues.

A calm, local-first desktop and web workspace for your three North Stars, daily closeout, recurring routines, and deep focus.

Built around intentional constraints: organize long-term work under **3 North Stars**, cap daily one-time tasks at **5 per day** with an unlimited backlog, add optional **mini checklists** inside tasks, track deep work with a wall-clock stopwatch and sprint presets, and run a **90-second Daily Closeout** every evening to score today and lock in tomorrow's `#1 First Move` — all stored locally on your machine with zero accounts or cloud lock-in.

---

## Screenshots

<!-- Add screenshots to docs/screenshots/ and uncomment below:
![Home & Focus Workspace](docs/screenshots/home.png)
![Weekly Plan](docs/screenshots/plan.png)
![Weekly Review](docs/screenshots/review.png)
-->

_Screenshots coming soon._

---

## Features

- **Three North Stars (`/quests`)** — Exactly three long-term directions (initialized with neutral `North Star 1`, `North Star 2`, `North Star 3` placeholders you rename to your own), with optional one-line "why" statements, 4-week trends, and 1-click / `#1` `#2` `#3` task tagging.
- **Today & Live Focus Timer (`/`, `/focus`)** — Today's list with the locked-in First Move, `Space` to start/pause, and an opt-in full-screen focus mode (`Esc` to leave) with a timestamp-accurate stopwatch (splits cleanly across midnight), sprint presets (`25m` / `45m` / `60m` / `Open`) with a chime or Windows notification when the target is reached, Day Ring score meter, subtle completion burst & muteable chimes, and a "Day won" celebration when all planned tasks finish.
- **Mini Checklists** — Optional sub-steps inside any task with a compact progress ring pill on task cards and live checkoff beneath the running timer in Focus mode.
- **90-Second Daily Closeout & History (`/review`)** — Automatic objective day scorecard (50% execution + 50% daily focus floor + North Star balance), 1–10 overall day rating, quick `+` / `−` points, unfinished-task triage, tomorrow priming with a starred `#1 First Move`, plus a full Review History timeline with a 30-day score-vs-rating chart and the Weekly Review tab.
- **Global Quick Capture & System Tray (Electron)** — Press `Ctrl+Shift+Space` anywhere on your desktop to pop up a floating frosted capture bar, pick a North Star (`Alt+1` / `Alt+2` / `Alt+3`), toggle Backlog/Today with `Tab`, and press Enter. Closing the window hides Focus quietly to the system tray, with an optional "Start in background at login" toggle.
- **Weekly Plan (`/plan`)** — Week-by-week calendar columns with a strict **5 open tasks per day** cap, an unlimited drag-and-drop backlog dock, collapsible completed drawers, and scheduled routines displayed alongside daily tasks.
- **Quick Rank Duel** — Guided A-vs-B pairwise ranking to establish a strict `#1 → #N` execution order for Today (or defer tasks to tomorrow).
- **Recurring Routines** — Fixed recurring habits excluded from the 5-task daily cap, supporting Daily, Weekdays, Custom weekdays, and anchored Every-N-days/weeks/months schedules with optional set times and rough duration tracking.
- **Focus totals (Review → History)** — Today / This Week / All-Time metrics per North Star at the top of the History tab (`/overview` redirects there).
- **Command Palette & Keyboard Flow** — Fast search, navigation, sound toggle, quick capture, and backup export/import (`⌘K` / `Ctrl+K`).
- **100% Local-First Persistence** — Runs as a native Electron desktop app or in your browser. Data is saved atomically to `focus-data.json` in the app's own data folder, with automatic daily backups.

---

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v20+ recommended) and `npm`

### 1. Clone and install

```bash
git clone https://github.com/Nik-Code12/focus.git
cd focus
npm install
```

### 2. Run as a Desktop App (Electron — Windows, macOS, Linux)

```bash
npm run start:desktop
```

This builds the production bundle and launches Focus in a native desktop window backed by a local-only (`127.0.0.1`) embedded server.

### 3. Or run in your Browser (Development Mode)

```bash
npm run dev
```

Then open [http://127.0.0.1:8080](http://127.0.0.1:8080).

---

## Windows Desktop Helpers

If you're on Windows and want a quick desktop launcher after running `npm install` and `npm run build`:

- **`start-focus.bat`** — Builds if needed and launches the Electron app.
- **`Focus.vbs`** — Launches the Electron app without showing a console window.
- **`Create-Desktop-Shortcut.ps1`** — Creates a `Focus.lnk` Desktop shortcut with the Focus Ring icon:
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\Create-Desktop-Shortcut.ps1
  ```

---

## Privacy & Data Storage

- **No accounts, no cloud sync, no telemetry.** Everything stays on your computer.
- When running via Electron (`npm run start:desktop`) or the local Vite server (`npm run dev`), your state is persisted outside the repository, in the app's data folder (`%APPDATA%\Focus\data` on Windows, `~/Library/Application Support/Focus/data` on macOS, `~/.config/Focus/data` on Linux):
  - `focus-data.json` (live data, written atomically)
  - `backups/focus-backup-YYYY-MM-DD.json` (daily snapshot backups)
- `Ctrl+K` → **Open data folder** opens it. Set `FOCUS_DATA_DIR` to use another folder.
- Older versions kept the data in the repo's `data/` folder. The desktop app moves it on first start (the old file is kept as `data/focus-data.moved-<date>.json`); `data/` is ignored by `.gitignore`, so personal tasks and reflections are never accidentally committed.
- When running purely as a static web app without the local `/api/data` server, Focus automatically falls back to browser `localStorage`.

### Privacy check before pushing (for contributors)

If you push a fork of Focus that you also use day to day, an optional Git hook can stop your own North Star names, task titles or other personal terms from being published by accident:

```bash
git config core.hooksPath .githooks
```

Before each push, `scripts/check-private-terms.mjs` checks the pushed files, every new change, and the commit messages and author lines. It reads your North Star names and task titles straight from your Focus data file. It also reads any extra terms from `~/.config/focus/private-terms.txt`: one per line, or `data: <path>` to read names from another data file. These terms never go into the repository. It also refuses app data files such as `data/*.json`. Run it by hand with `node scripts/check-private-terms.mjs` (unpushed commits) or `--all` (the whole history).

---

## Available Scripts

| Command                 | Description                                                     |
| ----------------------- | --------------------------------------------------------------- |
| `npm run dev`           | Start the local Vite dev server on `http://127.0.0.1:8080`      |
| `npm run build`         | Build the production web bundle (`dist/`)                       |
| `npm run start:desktop` | Build and launch the native Electron desktop app                |
| `npm run electron`      | Launch the Electron desktop app using an existing `dist/` build |
| `npm run test`          | Run the Vitest test suite once                                  |
| `npm run test:watch`    | Run Vitest in watch mode                                        |
| `npm run lint`          | Run ESLint across the codebase                                  |
| `npm run format`        | Format files with Prettier                                      |

---

## Tech Stack

- **UI:** React 19, TypeScript, Tailwind CSS v4, Radix UI primitives, Lucide icons
- **Routing & State:** TanStack Router / TanStack Start, TanStack Query
- **Desktop:** Electron (embedded loopback server + local disk JSON persistence)
- **Testing:** Vitest & Testing Library

---

## License

This project is licensed under the [MIT License](LICENSE).
