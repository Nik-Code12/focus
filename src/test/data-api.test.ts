// @vitest-environment node
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

type Handler = (req: http.IncomingMessage, res: http.ServerResponse) => void;
type CreateDataApi = (options: {
  dataDir: string;
  isAllowedHost?: (host: string | undefined) => boolean;
}) => Handler;

const require = createRequire(import.meta.url);
const { createDataApi, createProposalApi, localDateISO } =
  require("../../electron/data-api.cjs") as {
    createDataApi: CreateDataApi;
    createProposalApi: CreateDataApi;
    localDateISO: () => string;
  };

let dataDir: string;
let server: http.Server;
let base: string;

function sample(taskCount: number, questCount = 3) {
  return {
    version: 5,
    quests: Array.from({ length: questCount }, (_, i) => ({
      id: `q${i}`,
      name: `N${i}`,
      color: "teal",
      archived: false,
    })),
    tasks: Array.from({ length: taskCount }, (_, i) => ({
      id: `t${i}`,
      title: `Task ${i}`,
      questId: "q0",
      elapsedSeconds: 0,
      done: false,
      scheduledDate: null,
    })),
    activeTimer: { taskId: null, startedAtTimestamp: null },
    weeklyFloorGoal: 20,
  };
}

function post(
  body: unknown,
  headers: Record<string, string> = { "Content-Type": "application/json" },
) {
  return fetch(`${base}/api/data`, { method: "POST", headers, body: JSON.stringify(body) });
}

const readData = () => JSON.parse(fs.readFileSync(path.join(dataDir, "focus-data.json"), "utf-8"));
const backupFiles = () => fs.readdirSync(path.join(dataDir, "backups")).sort();

async function startServer(
  isAllowedHost?: (host: string | undefined) => boolean,
  create: CreateDataApi = createDataApi,
) {
  server = http.createServer(create({ dataDir, ...(isAllowedHost ? { isAllowedHost } : {}) }));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

beforeEach(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "focus-data-api-"));
  await startServer();
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("data API", () => {
  it("reports a missing file, then round-trips a write", async () => {
    expect(await (await fetch(`${base}/api/data`)).json()).toEqual({ exists: false, data: null });
    expect((await post(sample(2))).status).toBe(200);
    const got = (await (await fetch(`${base}/api/data`)).json()) as {
      exists: boolean;
      data: unknown;
    };
    expect(got.exists).toBe(true);
    expect(got.data).toEqual(sample(2));
  });

  it("keeps the start-of-day backup and never overwrites it later that day", async () => {
    await post(sample(5)); // first ever write: nothing to back up yet
    expect(fs.existsSync(path.join(dataDir, "backups"))).toBe(false);

    await post(sample(6)); // first write over an existing file: backs up the 5-task state
    await post(sample(7));
    const dayBackup = path.join(dataDir, "backups", `focus-backup-${localDateISO()}.json`);
    expect(JSON.parse(fs.readFileSync(dayBackup, "utf-8")).tasks).toHaveLength(5);
    expect(readData().tasks).toHaveLength(7);
  });

  it("keeps a safety copy before a write that wipes most of the data", async () => {
    await post(sample(10));
    await post(sample(9)); // normal edit: no safety copy
    expect(backupFiles().filter((f) => f.startsWith("focus-safety-"))).toHaveLength(0);

    await post(sample(0, 0)); // erase
    const safety = backupFiles().filter((f) => f.startsWith("focus-safety-"));
    expect(safety).toHaveLength(1);
    expect(
      JSON.parse(fs.readFileSync(path.join(dataDir, "backups", safety[0]!), "utf-8")).tasks,
    ).toHaveLength(9);
    expect(readData().tasks).toHaveLength(0);
  });

  it("rejects non-JSON and cross-origin writes without touching the file", async () => {
    await post(sample(3));
    expect((await post(sample(0, 0), { "Content-Type": "text/plain" })).status).toBe(415);
    expect(
      (
        await post(sample(0, 0), {
          "Content-Type": "application/json",
          Origin: "https://evil.example",
        })
      ).status,
    ).toBe(403);
    expect((await post({ hello: "world" })).status).toBe(400);
    expect(readData().tasks).toHaveLength(3);
  });

  it("answers only allowed Host headers when a host check is configured", async () => {
    await new Promise((resolve) => server.close(resolve));
    await startServer((host) => host === "allowed.test");
    expect((await fetch(`${base}/api/data`)).status).toBe(403);
  });

  it("keeps the last file of an older data version for good", async () => {
    await post(sample(4));
    await post({ ...sample(4), version: 6 });
    await post({ ...sample(1), version: 6 });
    const kept = path.join(dataDir, "backups", "focus-version-5.json");
    expect(JSON.parse(fs.readFileSync(kept, "utf-8"))).toEqual(sample(4));
  });

  it("holds a proposal until it is cleared, away from the data", async () => {
    await new Promise((resolve) => server.close(resolve));
    await startServer(undefined, createProposalApi);
    const url = `${base}/api/proposal`;
    const read = async () => ((await (await fetch(url)).json()) as { proposal: unknown }).proposal;
    const send = (body: unknown, headers = {}) =>
      fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
      });
    const evil = { Origin: "https://evil.example" };
    const proposal = { note: "Früh anfangen", tasks: [{ title: "Read" }] };
    expect(await read()).toBeNull();
    expect((await send({ tasks: [] })).status).toBe(400);
    expect((await send(proposal, evil)).status).toBe(403);
    expect((await send(proposal)).status).toBe(200);
    expect(await read()).toEqual(proposal);
    expect((await fetch(url, { method: "DELETE", headers: evil })).status).toBe(403);
    expect((await fetch(url, { method: "DELETE" })).status).toBe(200);
    expect(await read()).toBeNull();
    expect((await fetch(url, { method: "PUT" })).status).toBe(405);
    expect(fs.existsSync(path.join(dataDir, "focus-data.json"))).toBe(false);
  });
});
