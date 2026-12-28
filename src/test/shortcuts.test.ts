// @vitest-environment node
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

const { keepShortcuts } = createRequire(import.meta.url)("../../electron/shortcuts.cjs") as {
  keepShortcuts: (options: Record<string, unknown>) => void;
};

let dir: string;
const inDir = (...p: string[]) => path.join(dir, ...p);
let writes: string[];
const shell = {
  readShortcutLink: (file: string) => JSON.parse(fs.readFileSync(file, "utf-8")) as object,
  writeShortcutLink: (file: string, how: string, link: object) => {
    writes.push(`${how} ${path.relative(dir, file)}`);
    fs.writeFileSync(file, JSON.stringify(link));
  },
};
const run = (exe = "C:\\Focus\\Focus.exe") => {
  writes = [];
  const folders = { startMenu: inDir("menu"), desktop: inDir("desk") };
  keepShortcuts({ shell, exe, icon: "i.ico", appId: "app", ...folders });
  return writes;
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "focus-links-"));
  for (const d of ["menu", "desk"]) fs.mkdirSync(inDir(d));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

it("creates both icons once, and does not bring back a deleted desktop icon", () => {
  expect(run()).toHaveLength(2);
  expect(run()).toEqual([]);
  fs.rmSync(inDir("desk", "Focus.lnk"));
  expect(run()).toEqual([]);
});

it("corrects icons that open an older Focus", () => {
  fs.writeFileSync(
    inDir("desk", "Focus.lnk"),
    JSON.stringify({ target: "C:\\repo\\electron.exe", args: "." }),
  );
  expect(run().map((w) => w.split(" ")[0])).toEqual(["create", "replace"]);
  expect(run("D:\\New\\Focus.exe")).toHaveLength(2);
});
