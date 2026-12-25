#!/usr/bin/env node
// Read-only worktree prune audit for DeepSeek Harness.
// Classifies every git worktree by size, merge state, uncommitted work, remote/PR state,
// and the most recent chat that operated in it. Emits a table sorted by size with a
// suggested bucket. Never deletes anything; deletion stays a human-gated playbook step.
//
// Usage: node worktree-audit.mjs [-b <ref>] [repo-path]
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { zstdDecompressSync } from "node:zlib";

function runGit(repo, args, allowFailure = false) {
  const result = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" });
  if (!allowFailure && result.status !== 0) {
    throw new Error((result.stderr || result.stdout || "git failed").trim());
  }
  return { ok: result.status === 0, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

export function parseArgs(argv) {
  let base = "";
  let repo = "";
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "-b" || arg === "--base") {
      const value = argv[++index];
      if (!value) throw new Error(`${arg} needs a ref`);
      base = value;
    } else if (arg === "-h" || arg === "--help") {
      return { help: true };
    } else if (arg.startsWith("-")) {
      throw new Error(`unknown option: ${arg}`);
    } else {
      repo = arg;
      break;
    }
  }
  return { help: false, base, repo };
}

export function humanSize(bytes) {
  if (bytes < 1024) return `${bytes}B`;
  const units = ["K", "M", "G", "T"];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index++;
  }
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)}${units[index]}`;
}

function directorySize(path) {
  let total = 0;
  let entries;
  try {
    entries = readdirSync(path, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const child = join(path, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) total += directorySize(child);
    else {
      try {
        total += lstatSync(child).size;
      } catch {
        // Files can disappear while the audit runs.
      }
    }
  }
  return total;
}

export function classifyBucket({ dirty, pr, recent, merged }) {
  if (dirty.startsWith("wip:")) return "hold-wip";
  if (/\/open$|\/draft$/.test(pr)) return "hold-open-pr";
  if (recent) return "verify-recent-chat";
  if (merged === "YES" || pr !== "-") return "safe";
  return "review";
}

function pathNeedles(worktree) {
  const forward = worktree.replace(/\\/g, "/").replace(/\/+$/, "");
  const back = forward.replace(/\//g, "\\");
  const needles = new Set();
  for (const value of [forward, back]) {
    needles.add(value);
    needles.add(JSON.stringify(value).slice(1, -1));
  }
  return [...needles];
}

export function matchesWorktree(text, worktree) {
  const caseInsensitive = process.platform === "win32";
  const flags = caseInsensitive ? "iu" : "u";
  for (const needle of pathNeedles(worktree)) {
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`${escaped}(?=[/\\\\"'\\s,;:)]|$)`, flags).test(text)) return true;
  }
  return false;
}

function sessionLogs() {
  const home = process.env.DSH_HOME?.trim() || join(homedir(), ".dsh");
  const sessions = join(home, "sessions");
  if (!existsSync(sessions)) return [];
  const logs = [];
  for (const project of readdirSync(sessions, { withFileTypes: true })) {
    if (!project.isDirectory()) continue;
    const projectDir = join(sessions, project.name);
    for (const session of readdirSync(projectDir, { withFileTypes: true })) {
      if (!session.isDirectory()) continue;
      const sessionDir = join(projectDir, session.name);
      for (const file of readdirSync(sessionDir)) {
        if (file.endsWith(".jsonl.zstd")) logs.push(join(sessionDir, file));
      }
    }
  }
  return logs;
}

export function findLastChat(worktree, logs = sessionLogs(), now = Date.now()) {
  let lastMs = 0;
  for (const file of logs) {
    let text;
    try {
      const mtimeMs = statSync(file).mtimeMs;
      if (mtimeMs <= lastMs) continue;
      text = zstdDecompressSync(readFileSync(file)).toString("utf8");
    } catch {
      continue;
    }
    if (matchesWorktree(text, worktree)) lastMs = statSync(file).mtimeMs;
  }
  if (lastMs === 0) return { last: "-", lastTs: 0, recent: false };
  const date = new Date(lastMs);
  const last = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const recent = (now - lastMs) / 86400000 <= 4;
  return { last, lastTs: lastMs / 1000, recent };
}

function resolveBase(repo, requested) {
  if (requested) return requested;
  const head = runGit(repo, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], true);
  const candidates = [head.stdout.trim(), "origin/main", "origin/master"];
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (runGit(repo, ["rev-parse", "--verify", "--quiet", `${candidate}^{commit}`], true).ok) {
      process.stderr.write(`warn: no -b given; MERGED checks against ${candidate}\n`);
      return candidate;
    }
  }
  throw new Error(
    "no base ref (origin/HEAD, origin/main, origin/master all missing); pass -b <ref>",
  );
}

function pullRequests(repo) {
  const origin = spawnSync(
    "origin",
    [
      "pr",
      "list",
      "--author",
      "@me",
      "--state",
      "all",
      "--limit",
      "1000",
      "--json",
      "number,status,headRef",
    ],
    { cwd: repo, encoding: "utf8" },
  );
  if (origin.status === 0) {
    try {
      return JSON.parse(origin.stdout).map((pr) => ({
        number: pr.number,
        state: String(pr.status).toLowerCase(),
        head: pr.headRef,
      }));
    } catch {
      // Fall through to gh.
    }
  }
  const gh = spawnSync(
    "gh",
    [
      "pr",
      "list",
      "--author",
      "@me",
      "--state",
      "all",
      "--limit",
      "1000",
      "--json",
      "number,state,headRefName",
    ],
    { cwd: repo, encoding: "utf8" },
  );
  if (gh.status === 0) {
    try {
      return JSON.parse(gh.stdout).map((pr) => ({
        number: pr.number,
        state: String(pr.state).toLowerCase(),
        head: pr.headRefName,
      }));
    } catch {
      return [];
    }
  }
  return [];
}

export function runAudit({ base: requestedBase = "", repo: requestedRepo = "" } = {}) {
  let repo = requestedRepo || runGit(process.cwd(), ["rev-parse", "--show-toplevel"]).stdout.trim();
  if (!repo) throw new Error("not in a git repo; pass a repo path");
  if (!existsSync(repo)) throw new Error(`not a git repo: ${repo}`);
  if (!runGit(repo, ["rev-parse", "--git-dir"], true).ok)
    throw new Error(`not a git repo: ${repo}`);
  const base = resolveBase(repo, requestedBase);
  if (base.startsWith("origin/")) {
    runGit(
      repo,
      [
        "fetch",
        "origin",
        `+refs/heads/${base.slice("origin/".length)}:refs/remotes/${base}`,
        "--quiet",
      ],
      true,
    );
  }
  if (!runGit(repo, ["rev-parse", "--verify", "--quiet", `${base}^{commit}`], true).ok) {
    throw new Error(`base ref not found: ${base}`);
  }
  const worktreeOutput = runGit(repo, ["worktree", "list", "--porcelain"]).stdout;
  const worktrees = worktreeOutput
    .split(/\r?\n/)
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.slice("worktree ".length));
  const main = worktrees[0];
  if (!main) throw new Error("git worktree list returned no worktrees");
  const prs = pullRequests(repo);
  const logs = sessionLogs();
  const now = Date.now();
  const rows = [];
  for (const wt of worktrees) {
    if (wt === main) continue;
    const bytes = directorySize(wt);
    const head = runGit(wt, ["rev-parse", "HEAD"], true).stdout.trim();
    let headTs = 0;
    if (head) {
      const timestamp = runGit(wt, ["log", "-1", "--format=%ct", "HEAD"], true).stdout.trim();
      headTs = Number(timestamp) || 0;
    }
    const age = headTs > 0 ? `${Math.floor((now / 1000 - headTs) / 86400)}d` : "?";
    const merged =
      head && runGit(wt, ["merge-base", "--is-ancestor", head, base], true).ok ? "YES" : "no";
    const status = runGit(wt, ["status", "--porcelain"], true).stdout;
    const statusLines = status.split(/\r?\n/).filter(Boolean);
    let dirty = "clean";
    if (statusLines.length > 0) {
      const tracked = statusLines.filter((line) => !line.startsWith("??"));
      dirty = tracked.length > 0 ? `wip:${tracked.length}` : `scratch:${statusLines.length}`;
    }
    const branch = runGit(wt, ["symbolic-ref", "--quiet", "--short", "HEAD"], true).stdout.trim();
    let remote = "detached";
    if (branch) {
      remote = "no-remote";
      if (
        runGit(wt, ["show-ref", "--verify", "--quiet", `refs/remotes/origin/${branch}`], true).ok
      ) {
        const remoteHead = runGit(wt, ["rev-parse", `origin/${branch}`], true).stdout.trim();
        if (remoteHead === head) remote = "pushed";
        else {
          const ahead = runGit(
            wt,
            ["rev-list", "--count", `origin/${branch}..HEAD`],
            true,
          ).stdout.trim();
          remote = `ahead${ahead}`;
        }
      }
    }
    const prMatch = branch ? prs.find((pr) => pr.head === branch) : undefined;
    const pr = prMatch ? `#${prMatch.number}/${prMatch.state}` : "-";
    const { last, recent } = findLastChat(wt, logs, now);
    const bucket = classifyBucket({ dirty, pr, recent, merged });
    rows.push({ bytes, size: humanSize(bytes), age, merged, dirty, remote, pr, last, bucket, wt });
  }
  rows.sort((left, right) => right.bytes - left.bytes);
  return { base, rows };
}

export function formatReport({ base, rows }) {
  const lines = [
    `# base: ${base}`,
    "SIZE\tAGE\tMERGED\tDIRTY\tREMOTE\tPR\tLAST_CHAT\tBUCKET\tWORKTREE",
  ];
  for (const row of rows) {
    lines.push(
      [
        row.size,
        row.age,
        row.merged,
        row.dirty,
        row.remote,
        row.pr,
        row.last,
        row.bucket,
        row.wt,
      ].join("\t"),
    );
  }
  return `${lines.join("\n")}\n`;
}

const HELP = `Usage: worktree-audit.mjs [-b <ref>] [repo-path]
  repo-path defaults to the current repo.
  -b sets the ref the MERGED column checks against (e.g. origin/integration).`;

export function main(argv) {
  try {
    const options = parseArgs(argv);
    if (options.help) {
      process.stdout.write(`${HELP}\n`);
      return 0;
    }
    process.stdout.write(formatReport(runAudit(options)));
    return 0;
  } catch (error) {
    process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
    return error instanceof Error && error.message.startsWith("unknown option") ? 2 : 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
