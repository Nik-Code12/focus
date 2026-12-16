#!/usr/bin/env node
/**
 * Privacy check for this public repository: refuses a push that would publish personal data.
 *
 * It looks for personal terms in everything a push would publish: the files of each pushed
 * commit, every change in commits not yet on the remote, and their messages and author
 * lines. It also refuses app data files (data/*.json, backups, pending captures).
 *
 * The terms never live in this repository. They come from:
 *   1. A terms file, one term per line ('#' starts a comment), by default
 *      ~/.config/focus/private-terms.txt (or the path in FOCUS_PRIVATE_TERMS_FILE).
 *      A line "data: <path>" adds another Focus data file to read names from.
 *   2. Your Focus data file (the folder the app uses, or FOCUS_DATA_DIR): every North Star
 *      name and every task title at least MIN_TITLE_LENGTH characters long.
 * Names from the data file that already appear in the history of the remote's default branch
 * (the app's demo tasks, kept in your data) are skipped; terms from the terms file never are,
 * so list anything that must always be blocked there.
 * Matching ignores case. With no terms at all the check fails, so it never passes silently.
 *
 * Usage:
 *   node scripts/check-private-terms.mjs              commits not on any remote + current files
 *   node scripts/check-private-terms.mjs --all        the whole history of HEAD
 *   node scripts/check-private-terms.mjs --pre-push   as the Git hook (refs on stdin)
 *   node scripts/check-private-terms.mjs --list       show where the terms come from
 * Install the hook once per clone:  git config core.hooksPath .githooks
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { resolveDataDir } = require("../electron/data-dir.cjs");

const MIN_TITLE_LENGTH = 6;
const ZERO_SHA = /^0+$/;
const BLOCKED_PATHS = [
  /(^|\/)data\/[^/]+\.json$/i,
  /focus-data[^/]*\.json$/i,
  /focus-backup[^/]*\.json$/i,
  /quick-capture-pending\.json$/i,
  /desktop-settings\.json$/i,
];

function git(args, input) {
  return execFileSync("git", args, {
    encoding: "utf8",
    maxBuffer: 512 * 1024 * 1024,
    stdio: ["pipe", "pipe", "pipe"],
    ...(input === undefined ? {} : { input }),
  });
}

function termsFilePath() {
  return (
    process.env.FOCUS_PRIVATE_TERMS_FILE ||
    path.join(os.homedir(), ".config", "focus", "private-terms.txt")
  );
}

/** Names from a Focus data file: North Stars and longer task and routine titles. */
function namesFromDataFile(file) {
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  const data = raw?.data ?? raw;
  const names = [];
  for (const q of data?.quests ?? []) if (typeof q?.name === "string") names.push(q.name);
  for (const list of [data?.tasks, data?.routines]) {
    for (const t of list ?? []) {
      if (typeof t?.title === "string" && t.title.trim().length >= MIN_TITLE_LENGTH)
        names.push(t.title);
    }
  }
  return names;
}

/** The remote's default branch (origin/main), or null when there is no remote copy yet. */
function publishedRef() {
  for (const args of [
    ["symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"],
    ["rev-parse", "--verify", "--quiet", "refs/remotes/origin/main"],
  ]) {
    try {
      const out = git(args).trim();
      if (out) return args[0] === "rev-parse" ? "refs/remotes/origin/main" : out;
    } catch {
      // try the next way
    }
  }
  return null;
}

/** Which of `names` (lower case) already appear in the published default branch's history. */
function alreadyPublished(names) {
  const ref = publishedRef();
  if (!ref || names.length === 0) return new Set();
  try {
    const history = git([
      "log",
      "-p",
      "--no-color",
      "--no-ext-diff",
      "--format=%B",
      ref,
    ]).toLowerCase();
    return new Set(names.filter((name) => history.includes(name)));
  } catch {
    return new Set();
  }
}

function loadTerms() {
  const sources = [];
  const terms = new Set();
  const add = (term) => {
    const clean = term.trim();
    if (clean.length >= 3) terms.add(clean.toLowerCase());
  };
  const dataNames = new Set();
  const dataFiles = [path.join(resolveDataDir().dataDir, "focus-data.json")];

  const file = termsFilePath();
  if (fs.existsSync(file)) {
    let count = 0;
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const text = line.replace(/#.*$/, "").trim();
      if (!text) continue;
      const directive = /^data:\s*(.+)$/i.exec(text);
      if (directive?.[1]) dataFiles.push(directive[1].trim());
      else {
        add(text);
        count += 1;
      }
    }
    sources.push(`${file}: ${count} terms`);
  } else {
    sources.push(`${file}: not found`);
  }

  for (const dataFile of [...new Set(dataFiles.map((f) => path.resolve(f)))]) {
    if (!fs.existsSync(dataFile)) {
      sources.push(`${dataFile}: not found`);
      continue;
    }
    try {
      const names = namesFromDataFile(dataFile);
      names.forEach((n) => {
        if (n.trim().length >= 3) dataNames.add(n.trim().toLowerCase());
      });
      sources.push(`${dataFile}: ${names.length} names`);
    } catch (err) {
      sources.push(`${dataFile}: unreadable (${err.message})`);
    }
  }
  const published = alreadyPublished([...dataNames]);
  let skipped = 0;
  for (const name of dataNames) {
    if (published.has(name) && !terms.has(name)) skipped += 1;
    else terms.add(name);
  }
  if (skipped > 0)
    sources.push(`${skipped} names skipped: already published on the remote (demo data)`);
  return { terms: [...terms], sources };
}

/** The commits a push of `localSha` would add, as rev-list arguments. */
function rangeFor(localSha, remoteSha) {
  if (!ZERO_SHA.test(remoteSha)) {
    try {
      git(["cat-file", "-e", `${remoteSha}^{commit}`]);
      return [`${remoteSha}..${localSha}`];
    } catch {
      // The remote tip isn't here: fall back to everything no remote has.
    }
  }
  return [localSha, "--not", "--remotes"];
}

function findTerms(text, terms) {
  const lower = text.toLowerCase();
  return terms.filter((term) => lower.includes(term));
}

function shorten(line) {
  const clean = line.trim();
  return clean.length > 140 ? `${clean.slice(0, 137)}...` : clean;
}

/** Problems in the commits of `range` (changes, messages, authors, file names). */
function checkCommits(range, terms) {
  const problems = [];
  const log = git([
    "log",
    "-p",
    "--no-color",
    "--no-ext-diff",
    "--format=@@commit %H%n%an <%ae>%n%cn <%ce>%n%B",
    ...range,
  ]);
  let commit = "";
  let inDiff = false;
  for (const line of log.split("\n")) {
    if (line.startsWith("@@commit ")) {
      commit = line.slice(9, 17);
      inDiff = false;
      continue;
    }
    if (line.startsWith("diff --git ")) inDiff = true;
    if (inDiff) {
      const addedPath = /^\+\+\+ b\/(.+)$/.exec(line)?.[1];
      if (addedPath && BLOCKED_PATHS.some((re) => re.test(addedPath))) {
        problems.push(`${commit}: app data file ${addedPath}`);
      }
      // In a diff only added lines (and file names) publish something new: removed lines and
      // unchanged context are already public or being taken out.
      if (!line.startsWith("+") && !line.startsWith("diff --git ")) continue;
    }
    // Header lines (author, committer, message) are checked in full.
    for (const term of findTerms(line, terms)) {
      problems.push(`${commit}: "${term}" in: ${shorten(line)}`);
    }
  }
  return problems;
}

/** Problems in the files of commit `sha` as they stand. */
function checkTree(sha, terms) {
  const problems = [];
  for (const file of git(["ls-tree", "-r", "--name-only", sha]).split("\n").filter(Boolean)) {
    if (BLOCKED_PATHS.some((re) => re.test(file)))
      problems.push(`${sha.slice(0, 8)}: app data file ${file}`);
    for (const term of findTerms(file, terms))
      problems.push(`${sha.slice(0, 8)}: "${term}" in file name ${file}`);
  }
  if (terms.length === 0) return problems;
  let out = "";
  try {
    out = git([
      "grep",
      "-I",
      "-n",
      "-i",
      "-F",
      "--no-color",
      ...terms.flatMap((t) => ["-e", t]),
      sha,
      "--",
    ]);
  } catch (err) {
    if (err.status !== 1) throw err; // 1 = no match
  }
  for (const line of out.split("\n").filter(Boolean)) {
    const hit = findTerms(line.slice(sha.length + 1), terms)[0] ?? "?";
    problems.push(`${sha.slice(0, 8)}: "${hit}" in ${shorten(line.slice(sha.length + 1))}`);
  }
  return problems;
}

function main() {
  const mode = process.argv[2] ?? "--local";
  const { terms, sources } = loadTerms();

  if (mode === "--list") {
    console.log(sources.join("\n"));
    console.log(`${terms.length} terms in total.`);
    return 0;
  }
  if (terms.length === 0) {
    console.error("Privacy check: no personal terms found, so it cannot check anything.");
    console.error(sources.map((s) => `  ${s}`).join("\n"));
    console.error(
      `Create ${termsFilePath()} with one term per line (see scripts/check-private-terms.mjs).`,
    );
    return 1;
  }

  const targets = [];
  if (mode === "--pre-push") {
    const input = fs.readFileSync(0, "utf8");
    for (const line of input.split("\n").filter(Boolean)) {
      const [, localSha = "", , remoteSha = ""] = line.trim().split(/\s+/);
      if (!localSha || ZERO_SHA.test(localSha)) continue; // deleting a remote branch
      targets.push({ tip: localSha, range: rangeFor(localSha, remoteSha) });
    }
  } else if (mode === "--all") {
    targets.push({ tip: "HEAD", range: ["HEAD"] });
  } else {
    targets.push({ tip: "HEAD", range: ["HEAD", "--not", "--remotes"] });
  }

  const problems = [];
  for (const { tip, range } of targets) {
    const sha = git(["rev-parse", tip]).trim();
    problems.push(...checkTree(sha, terms), ...checkCommits(range, terms));
  }
  const unique = [...new Set(problems)];
  if (unique.length > 0) {
    console.error(`Privacy check: ${unique.length} problem(s). Nothing was pushed.`);
    for (const p of unique.slice(0, 40)) console.error(`  ${p}`);
    if (unique.length > 40) console.error(`  ...and ${unique.length - 40} more`);
    console.error(
      "Remove the personal data (rewrite unpushed commits if needed), then push again.",
    );
    return 1;
  }
  console.log(`Privacy check passed (${terms.length} terms).`);
  return 0;
}

process.exitCode = main();
