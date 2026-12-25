import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { zstdCompressSync } from "node:zlib";

import { describe, expect, it } from "vite-plus/test";

type LogModule = {
  appendLogRow(logfile: string, values: string[], now?: Date): void;
  cleanCell(value: string): string;
  main(argv: string[]): number;
};

type AuditModule = {
  parseArgs(argv: string[]): { help: boolean; base: string; repo: string };
  humanSize(bytes: number): string;
  classifyBucket(input: { dirty: string; pr: string; recent: boolean; merged: string }): string;
  matchesWorktree(text: string, worktree: string): boolean;
  findLastChat(
    worktree: string,
    logs?: string[],
    now?: number,
  ): { last: string; lastTs: number; recent: boolean };
  runAudit(options?: { base?: string; repo?: string }): {
    base: string;
    rows: {
      size: string;
      age: string;
      merged: string;
      dirty: string;
      remote: string;
      pr: string;
      last: string;
      bucket: string;
      wt: string;
    }[];
  };
  formatReport(report: { base: string; rows: Record<string, string>[] }): string;
};

async function load<T>(relativePath: string): Promise<T> {
  return (await import(pathToFileURL(resolve(relativePath)).href)) as T;
}

const LOG = "src/pstack-additions/skills/show-me-your-work/scripts/log.mjs";
const AUDIT = "src/pstack-additions/skills/poteto-mode/scripts/worktree-audit.mjs";

describe("show-me-your-work Node log helper", () => {
  it("writes the header once and appends cleaned rows", async () => {
    const log = await load<LogModule>(LOG);
    const directory = mkdtempSync(join(tmpdir(), "pstack-log-"));
    try {
      const file = join(directory, "nested", "decisions.tsv");
      log.appendLogRow(
        file,
        ["build", "did x", "why", "ev", "ok"],
        new Date("2026-01-02T03:04:05Z"),
      );
      log.appendLogRow(
        file,
        ["a\tb\nc\rd", "=SUM(1)", "+x", "ok", "@res"],
        new Date("2026-01-02T03:04:06Z"),
      );
      const text = readFileSync(file, "utf8");
      expect(text).toBe(
        [
          "ts\tphase\tdecision\twhy\tevidence\tresult",
          "2026-01-02T03:04:05Z\tbuild\tdid x\twhy\tev\tok",
          "2026-01-02T03:04:06Z\ta b c d\t'=SUM(1)\t'+x\tok\t'@res",
          "",
        ].join("\n"),
      );
      expect(log.cleanCell("@cmd")).toBe("'@cmd");
      const usage = spawnSync(process.execPath, [resolve(LOG), "only-one"], { encoding: "utf8" });
      expect(usage.status).toBe(1);
      expect(usage.stderr).toContain("usage: log.mjs");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe("worktree-audit Node helper", () => {
  it("parses arguments and classifies buckets", async () => {
    const audit = await load<AuditModule>(AUDIT);
    expect(audit.parseArgs(["-b", "origin/main", "repo"])).toEqual({
      help: false,
      base: "origin/main",
      repo: "repo",
    });
    expect(audit.parseArgs(["--help"])).toEqual({ help: true });
    expect(() => audit.parseArgs(["--nope"])).toThrow(/unknown option/);
    expect(
      audit.classifyBucket({ dirty: "wip:1", pr: "#1/open", recent: true, merged: "YES" }),
    ).toBe("hold-wip");
    expect(
      audit.classifyBucket({ dirty: "clean", pr: "#1/draft", recent: false, merged: "no" }),
    ).toBe("hold-open-pr");
    expect(
      audit.classifyBucket({ dirty: "clean", pr: "#1/closed", recent: false, merged: "no" }),
    ).toBe("safe");
    expect(audit.classifyBucket({ dirty: "clean", pr: "-", recent: false, merged: "no" })).toBe(
      "review",
    );
    expect(audit.humanSize(512)).toBe("512B");
    expect(audit.humanSize(1024 * 1024)).toBe("1.0M");
  });

  it("matches forward, backslash, and JSON-escaped worktree paths", async () => {
    const audit = await load<AuditModule>(AUDIT);
    expect(audit.matchesWorktree("cwd: C:/repo-a/src", "C:/repo-a")).toBe(true);
    expect(audit.matchesWorktree('{"cwd":"C:\\\\repo-a\\\\src"}', "C:/repo-a")).toBe(true);
    expect(audit.matchesWorktree("cwd: C:/repo-ab/src", "C:/repo-a")).toBe(false);
  });

  it("finds the last chat from a zstd session log and ignores corrupt logs", async () => {
    const audit = await load<AuditModule>(AUDIT);
    const directory = mkdtempSync(join(tmpdir(), "pstack-chat-"));
    try {
      const good = join(directory, "session.v4.jsonl.zstd");
      const bad = join(directory, "broken.jsonl.zstd");
      const now = Date.now();
      const logText = `${JSON.stringify({ type: "session", cwd: "C:\\repo\\worktree-a" })}\n`;
      writeFileSync(good, zstdCompressSync(Buffer.from(logText)));
      writeFileSync(bad, Buffer.from("not zstd"));
      const result = audit.findLastChat("C:/repo/worktree-a", [bad, good], now);
      expect(result.last).not.toBe("-");
      expect(result.recent).toBe(true);
      expect(audit.findLastChat("C:/repo/other", [bad, good], now).last).toBe("-");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("audits a real git worktree and reports DSH chat activity", async () => {
    const audit = await load<AuditModule>(AUDIT);
    const directory = mkdtempSync(join(tmpdir(), "pstack-audit-"));
    const originalHome = process.env.DSH_HOME;
    try {
      const repo = join(directory, "repo");
      const worktree = join(directory, "worktree-a");
      const dshHome = join(directory, "dsh-home");
      mkdirSync(repo);
      const git = (...args: string[]) =>
        execFileSync("git", args, {
          cwd: repo,
          encoding: "utf8",
          env: {
            ...process.env,
            GIT_AUTHOR_NAME: "Test",
            GIT_AUTHOR_EMAIL: "test@example.com",
            GIT_COMMITTER_NAME: "Test",
            GIT_COMMITTER_EMAIL: "test@example.com",
          },
        });
      git("init", "-b", "main");
      writeFileSync(join(repo, "file.txt"), "base\n");
      git("add", "file.txt");
      git("commit", "-m", "base");
      git("worktree", "add", "-b", "feature-a", worktree);
      writeFileSync(join(worktree, "file.txt"), "changed\n");
      git("-C", worktree, "commit", "-am", "change");
      process.env.DSH_HOME = dshHome;
      const report = audit.runAudit({ base: "main", repo });
      expect(report.rows).toHaveLength(1);
      expect(report.rows[0]).toMatchObject({
        merged: "no",
        dirty: "clean",
        remote: "no-remote",
        pr: "-",
        last: "-",
        bucket: "review",
      });
      const sessionDir = join(dshHome, "sessions", "--repo--", "session-1");
      mkdirSync(sessionDir, { recursive: true });
      writeFileSync(
        join(sessionDir, "session.v4.jsonl.zstd"),
        zstdCompressSync(Buffer.from(`${JSON.stringify({ cwd: worktree })}\n`)),
      );
      const active = audit.runAudit({ base: "main", repo });
      expect(active.rows[0]!.last).not.toBe("-");
      expect(active.rows[0]!.bucket).toBe("verify-recent-chat");
      expect(audit.formatReport(active)).toContain("# base: main\nSIZE\tAGE\tMERGED");
    } finally {
      if (originalHome === undefined) delete process.env.DSH_HOME;
      else process.env.DSH_HOME = originalHome;
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
