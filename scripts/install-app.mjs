// Puts the packed app (npm run package:win) into %LOCALAPPDATA%\Programs\Focus, or updates it there.
// An installed Focus must be closed first. The data in %APPDATA%\Focus is not touched.
import fs from "node:fs";
import path from "node:path";

const from = path.resolve("release/win-unpacked");
const programs = path.join(process.env.LOCALAPPDATA ?? "", "Programs");
const to = path.join(programs, "Focus");
if (!process.env.LOCALAPPDATA || !fs.existsSync(path.join(from, "Focus.exe")))
  throw new Error("Run this on Windows, after `npm run package:win`.");

const fresh = `${to}.new`;
const old = `${to}.old`;
fs.rmSync(fresh, { recursive: true, force: true });
fs.rmSync(old, { recursive: true, force: true });
fs.mkdirSync(programs, { recursive: true });
fs.cpSync(from, fresh, { recursive: true });
try {
  if (fs.existsSync(to)) fs.renameSync(to, old);
} catch {
  // Windows doesn't move the folder of a program that is running.
  fs.rmSync(fresh, { recursive: true, force: true });
  console.error("Focus is open. Right-click its icon next to the clock, choose Quit, then retry.");
  process.exit(1);
}
fs.renameSync(fresh, to);
fs.rmSync(old, { recursive: true, force: true });
console.log(`Installed: ${path.join(to, "Focus.exe")}`);
