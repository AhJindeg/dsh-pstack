import { readdirSync, readFileSync } from "node:fs";
import { join, posix, relative, sep } from "node:path";
import { describe, expect, it } from "vite-plus/test";

function walk(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

function collect(directory: string, prefix: string, map: Map<string, string>): void {
  for (const path of walk(directory)) {
    map.set(`${prefix}/${relative(directory, path).split(sep).join("/")}`, path);
  }
}

const shipped = new Map<string, string>();
collect("native/pstack/skills", "skills", shipped);
collect("src/pstack-overrides/pstack/skills", "skills", shipped);
collect("src/pstack-additions/skills", "skills", shipped);

function shippedText(path: string): string {
  const file = shipped.get(path);
  if (file === undefined) throw new Error(`missing shipped file ${path}`);
  return readFileSync(file, "utf8");
}

describe("shipped skills", () => {
  it("does not send agents to Cursor transcript paths or a nonexistent system prompt path", () => {
    for (const [path, file] of shipped) {
      if (!path.endsWith(".md")) continue;
      const text = readFileSync(file, "utf8");
      expect(text, path).not.toMatch(/~\/\.cursor\/projects/);
      expect(text, path).not.toMatch(/agent-transcripts\//);
      expect(text, path).not.toMatch(/system prompt names/i);
    }
  });

  it("resolves every Node script referenced by a shipped skill", () => {
    const references: string[] = [];
    for (const [path, file] of shipped) {
      if (!path.endsWith(".md")) continue;
      const skill = path.split("/")[1]!;
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(/node (scripts\/[A-Za-z0-9._/-]+)/g)) {
        const target = posix.join("skills", skill, match[1]!);
        references.push(target);
        expect(shipped.has(target), `${path} references ${match[1]} -> ${target}`).toBe(true);
      }
    }
    expect(references).toEqual(
      expect.arrayContaining([
        "skills/show-me-your-work/scripts/log.mjs",
        "skills/poteto-mode/scripts/worktree-audit.mjs",
      ]),
    );
  });

  it("keeps the DSH helper scripts in the additions tree", () => {
    expect(shipped.has("skills/show-me-your-work/scripts/log.mjs")).toBe(true);
    expect(shipped.has("skills/poteto-mode/scripts/worktree-audit.mjs")).toBe(true);
    expect(shippedText("skills/poteto-mode/scripts/worktree-audit.mjs")).toContain(
      "zstdDecompressSync",
    );
  });
});

describe("shipped adapter answers", () => {
  for (const path of ["native/dsh.md", "src/dsh.md"]) {
    it(`maps transcripts, Custom Mode, inline video, and unconfigured multi-seat roles in ${path}`, () => {
      const text = readFileSync(path, "utf8");
      expect(text).toContain("session.v4.jsonl.zstd");
      expect(text).toContain("zstdDecompressSync");
      expect(text).toContain("| Custom Mode |");
      expect(text).toContain("| Inline video playback |");
      expect(text).toContain("multi-seat role with no configured routes");
    });
  }
});
