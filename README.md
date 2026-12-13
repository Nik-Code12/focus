# Focus

> [!NOTE]
> **Status: In Active Development** — Focus is still a work in progress. Features, UI details, and local data structures may continue to evolve as development continues.

A calm, local-first desktop and web workspace for quests, weekly planning, recurring routines, and deep focus.

Built around intentional constraints: organize long-term work into **Quests**, cap daily one-time tasks at **5 per day** with an unlimited backlog, order your day with a quick pairwise duel, track exact deep-work time with a wall-clock stopwatch, and reflect every week — all stored locally on your machine with zero accounts or cloud lock-in.

---

## Screenshots

<!-- Add screenshots to docs/screenshots/ and uncomment below:
![Home & Focus Workspace](docs/screenshots/home.png)
![Weekly Plan](docs/screenshots/plan.png)
![Weekly Review](docs/screenshots/review.png)
-->

*Screenshots coming soon.*

---

## Features

- **Home & Live Focus Timer (`/`, `/focus`)** — Single-task zen focus mode with a timestamp-accurate stopwatch that splits sessions accurately across midnight/multi-day boundaries.
- **Weekly Plan (`/plan`)** — Week-by-week calendar columns with a strict **5 open tasks per day** cap, an unlimited drag-and-drop backlog dock, collapsible completed drawers, and scheduled routines displayed alongside daily tasks.
- **Quick Rank Duel** — Guided A-vs-B pairwise ranking to establish a strict `#1 → #N` execution order for Today (or defer tasks to tomorrow).
- **Recurring Routines** — Fixed recurring habits excluded from the 5-task daily cap, supporting Daily, Weekdays, Custom weekdays, and anchored Every-N-days/weeks/months schedules with optional set times and rough duration tracking.
- **Quests (`/quests`)** — Open-ended cumulative step and focus-hour tracking across color-coded quests, with relative effort distribution.
- **Overview & Weekly Review (`/overview`, `/review`)** — Strict Today / This Week / All-Time metrics, week-over-week deltas, daily breakdowns, and saved weekly ratings & reflections.
- **Command Palette & Keyboard Flow** — Fast search and navigation across tasks, quests, and views.
- **100% Local-First Persistence** — Runs as a native Electron desktop app or in your browser. Data is saved atomically to `data/focus-data.json` with automatic daily backups in `data/backups/`.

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
- When running via Electron (`npm run start:desktop`) or the local Vite server (`npm run dev`), your state is persisted to:
  - `data/focus-data.json` (live data, written atomically)
  - `data/backups/focus-backup-YYYY-MM-DD.json` (daily snapshot backups)
- Both paths are ignored by `.gitignore` so personal tasks and reflections are never accidentally committed.
- When running purely as a static web app without the local `/api/data` server, Focus automatically falls back to browser `localStorage`.

---

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the local Vite dev server on `http://127.0.0.1:8080` |
| `npm run build` | Build the production web bundle (`dist/`) |
| `npm run start:desktop` | Build and launch the native Electron desktop app |
| `npm run electron` | Launch the Electron desktop app using an existing `dist/` build |
| `npm run test` | Run the Vitest test suite once |
| `npm run test:watch` | Run Vitest in watch mode |
| `npm run lint` | Run ESLint across the codebase |
| `npm run format` | Format files with Prettier |

---

## Tech Stack

- **UI:** React 19, TypeScript, Tailwind CSS v4, Radix UI primitives, Lucide icons
- **Routing & State:** TanStack Router / TanStack Start, TanStack Query
- **Desktop:** Electron (embedded loopback server + local disk JSON persistence)
- **Testing:** Vitest & Testing Library

---

## License

This project is licensed under the [MIT License](LICENSE).
