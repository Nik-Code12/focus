# Focus

> [!NOTE]
> **Status: In Active Development** — Focus is still a work in progress. Features, UI details, and local data structures may continue to evolve as development continues.

**Open it, know exactly what to do now, and do it.** The thinking happens the evening before.

Focus is a local-first desktop app for one person. It shows one task large and everything else small. No accounts, no cloud, no AI inside.

---

## How it works

- **Path:** up to three **North Stars**, each with one current **milestone**, and tasks that lead there. At most five tasks a day.
- **Today:** the current task fills the screen, with the time it needs. `Space` starts and pauses. A ribbon shows the whole day, with your tasks flowing around fixed times such as an exam.
- **Something came up?** One question: is it more important? If yes, note where you stopped and switch. If not, it waits for the evening.
- **Evening session:** look back, answer one question, set tomorrow. Tomorrow you only follow the plan.
- **Routines with two bars:** a minimum so small that it is silly to skip, and a full goal.
- **Points instead of streaks:** calculated from the time you really tracked. The minimum of everything is zero, more earns points, a missed minimum costs a little. Compare your week with your usual and your best one, and see the last 26 weeks as a heat map. Days off are allowed.
- **Three lights:** morning, evening and night, following the clock or picked by hand.
- **Quick capture:** `Ctrl+Shift+Space` notes an idea from anywhere.

### Suggestions from an assistant

Focus has no AI, but an assistant on the same computer can leave suggestions while Focus runs. They appear when you plan a day, and nothing changes until you pick one.

```
POST http://127.0.0.1:47615/api/proposal   (Content-Type: application/json)
{ "note": "The exam is close.",
  "tasks": [{ "title": "Print the formula sheet", "star": "Degree", "estimate": 15, "why": "Needed for exam 3" }] }
```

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

## Install it on Windows

Run `npm run install:win`. It builds the app, installs or updates it in `%LOCALAPPDATA%\Programs\Focus`, and the first start adds a desktop and a Start menu icon. An installed Focus has to be closed for an update. `npm run package:win` only builds the zip in `release/`.

There is no classic installer on purpose: Smart App Control in Windows 11 blocks unsigned installers, but accepts the original Electron program.

### Without installing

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
  - `backups/focus-version-5.json` (the last file from before version 2, if you had one)
- **Settings → Data and backups** opens it. Set `FOCUS_DATA_DIR` to use another folder.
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
| `npm run install:win`   | Build and install or update the Windows app                     |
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
