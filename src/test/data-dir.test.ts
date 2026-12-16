// @vitest-environment node
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

type Prepared = {
  dataDir: string;
  migrated: boolean;
  movedTo?: string;
  legacyKeptAs?: string;
  legacyLeftover?: string;
  error?: string;
};
type Env = Record<string, string | undefined>;

const require = createRequire(import.meta.url);
const { prepareDataDir, defaultDataDir } = require("../../electron/data-dir.cjs") as {
  prepareDataDir: (options: {
    legacyDir: string;
    env?: Env;
    platform?: string;
    homedir?: string;
    now?: Date;
    move?: boolean;
  }) => Prepared;
  defaultDataDir: (options: { env?: Env; platform?: string; homedir?: string }) => string;
};

const DATA = JSON.stringify({
  version: 5,
  quests: [],
  tasks: [{ id: "real", title: "My real task" }],
});

let root: string;
let legacyDir: string;
let appData: string;
let env: Env;
const newDir = () => path.join(appData, "Focus", "data");
const prepare = (extra: { move?: boolean; env?: Env } = {}) =>
  prepareDataDir({
    legacyDir,
    env: extra.env ?? env,
    platform: "win32",
    homedir: root,
    now: new Date(2026, 11, 16, 9, 0),
    ...(extra.move === undefined ? {} : { move: extra.move }),
  });

function writeLegacy() {
  fs.mkdirSync(path.join(legacyDir, "backups"), { recursive: true });
  fs.writeFileSync(path.join(legacyDir, "focus-data.json"), DATA);
  fs.writeFileSync(path.join(legacyDir, "desktop-settings.json"), '{"trayEnabled":true}');
  fs.writeFileSync(path.join(legacyDir, "backups", "focus-backup-2026-12-15.json"), DATA);
  fs.writeFileSync(
    path.join(legacyDir, "backups", "focus-backup-2026-12-15.json.123.tmp"),
    "partial",
  );
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "focus-data-dir-"));
  legacyDir = path.join(root, "repo", "data");
  appData = path.join(root, "AppData", "Roaming");
  env = { APPDATA: appData };
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("where the data lives", () => {
  it("uses the app folder on each platform", () => {
    expect(
      defaultDataDir({
        env: { APPDATA: "C:\\Users\\me\\AppData\\Roaming" },
        platform: "win32",
        homedir: "C:\\Users\\me",
      }),
    ).toBe(path.join("C:\\Users\\me\\AppData\\Roaming", "Focus", "data"));
    expect(defaultDataDir({ env: {}, platform: "darwin", homedir: "/Users/me" })).toBe(
      path.join("/Users/me", "Library", "Application Support", "Focus", "data"),
    );
    expect(
      defaultDataDir({ env: { XDG_CONFIG_HOME: "/cfg" }, platform: "linux", homedir: "/home/me" }),
    ).toBe(path.join("/cfg", "Focus", "data"));
    expect(defaultDataDir({ env: {}, platform: "linux", homedir: "/home/me" })).toBe(
      path.join("/home/me", ".config", "Focus", "data"),
    );
  });

  it("uses FOCUS_DATA_DIR as given and never moves anything then", () => {
    writeLegacy();
    const scratch = path.join(root, "scratch");
    expect(prepare({ env: { ...env, FOCUS_DATA_DIR: scratch } })).toEqual({
      dataDir: scratch,
      migrated: false,
    });
    expect(fs.existsSync(path.join(legacyDir, "focus-data.json"))).toBe(true);
    expect(fs.existsSync(newDir())).toBe(false);
  });

  it("starts in the app folder when there is no old data", () => {
    expect(prepare()).toEqual({ dataDir: newDir(), migrated: false });
  });
});

describe("moving data out of the repo", () => {
  it("copies the data, settings and backups, then keeps the old file under another name", () => {
    writeLegacy();
    const result = prepare();

    expect(result).toMatchObject({ dataDir: newDir(), migrated: true });
    expect(fs.readFileSync(path.join(newDir(), "focus-data.json"), "utf-8")).toBe(DATA);
    expect(fs.readFileSync(path.join(newDir(), "desktop-settings.json"), "utf-8")).toBe(
      '{"trayEnabled":true}',
    );
    expect(fs.readdirSync(path.join(newDir(), "backups"))).toEqual([
      "focus-backup-2026-12-15.json",
    ]);

    // The old file is not deleted: it is renamed so nothing reads it again.
    expect(fs.existsSync(path.join(legacyDir, "focus-data.json"))).toBe(false);
    expect(fs.readFileSync(path.join(legacyDir, "focus-data.moved-2026-12-16.json"), "utf-8")).toBe(
      DATA,
    );
    expect(fs.readFileSync(path.join(legacyDir, "WHERE-IS-MY-DATA.txt"), "utf-8")).toContain(
      newDir(),
    );
    // No temp files are left behind.
    expect(fs.readdirSync(newDir()).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  it("does it once: the next start just uses the new folder", () => {
    writeLegacy();
    prepare();
    fs.writeFileSync(path.join(newDir(), "focus-data.json"), '{"changed":true}');
    expect(prepare()).toEqual({ dataDir: newDir(), migrated: false });
    expect(fs.readFileSync(path.join(newDir(), "focus-data.json"), "utf-8")).toBe(
      '{"changed":true}',
    );
  });

  it("leaves old data alone, and says so, when the new folder already has data", () => {
    fs.mkdirSync(newDir(), { recursive: true });
    fs.writeFileSync(path.join(newDir(), "focus-data.json"), '{"already":true}');
    writeLegacy();
    expect(prepare()).toEqual({
      dataDir: newDir(),
      migrated: false,
      legacyLeftover: path.join(legacyDir, "focus-data.json"),
    });
    expect(fs.readFileSync(path.join(legacyDir, "focus-data.json"), "utf-8")).toBe(DATA);
    expect(fs.readFileSync(path.join(newDir(), "focus-data.json"), "utf-8")).toBe(
      '{"already":true}',
    );
  });

  it("keeps using the old folder if the copy fails, instead of starting empty", () => {
    writeLegacy();
    // A file where the app folder should be makes creating it fail.
    fs.mkdirSync(path.join(appData), { recursive: true });
    fs.writeFileSync(path.join(appData, "Focus"), "not a folder");
    const result = prepare();
    expect(result.dataDir).toBe(legacyDir);
    expect(result.migrated).toBe(false);
    expect(result.error).toBeTruthy();
    expect(fs.readFileSync(path.join(legacyDir, "focus-data.json"), "utf-8")).toBe(DATA);
  });

  it("with move off (the dev server), uses the old folder until the app has moved the data", () => {
    writeLegacy();
    expect(prepare({ move: false })).toEqual({ dataDir: legacyDir, migrated: false });
    expect(fs.existsSync(path.join(legacyDir, "focus-data.json"))).toBe(true);
    expect(fs.existsSync(newDir())).toBe(false);

    prepare();
    expect(prepare({ move: false }).dataDir).toBe(newDir());
  });
});
