import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => ({ setSandboxMode: vi.fn() }));

vi.mock("@deepseek-ai/dsh-sandbox-policy", () => ({ setSandboxMode: mocks.setSandboxMode }));

import { apply } from "../readonly.ts";

describe("readonly preset policy", () => {
  it("sets the read-only sandbox for readonly and comment-sicko children only", () => {
    let listener:
      | ((value: { agent: { session: { header: { agentPreset?: string } } } }) => void)
      | undefined;
    const ctx = {
      effect: (fn: () => void) => {
        fn();
      },
      on: (_event: string, callback: typeof listener) => {
        listener = callback;
        return () => {};
      },
    };
    apply(ctx as never);
    expect(listener).toBeDefined();
    listener?.({ agent: { session: { header: { agentPreset: "readonly" } } } });
    expect(mocks.setSandboxMode).toHaveBeenCalledWith(
      { header: { agentPreset: "readonly" } },
      "read-only",
    );
    mocks.setSandboxMode.mockClear();
    listener?.({ agent: { session: { header: { agentPreset: "comment-sicko" } } } });
    expect(mocks.setSandboxMode).toHaveBeenCalledWith(
      { header: { agentPreset: "comment-sicko" } },
      "read-only",
    );
    mocks.setSandboxMode.mockClear();
    listener?.({ agent: { session: { header: { agentPreset: "poteto-agent" } } } });
    expect(mocks.setSandboxMode).not.toHaveBeenCalled();
    listener?.({ agent: { session: { header: {} } } });
    expect(mocks.setSandboxMode).not.toHaveBeenCalled();
  });
});

const PATCH = readFileSync("cordis.patch.yml", "utf8");

function presetBlock(id: string): string {
  const lines = PATCH.split(/\r?\n/);
  const start = lines.findIndex((line) => line === `    - id: preset-${id}`);
  if (start < 0) throw new Error(`preset ${id} not found`);
  const end = lines.findIndex((line, index) => index > start && line.startsWith("    - id: "));
  return lines.slice(start, end < 0 ? undefined : end).join("\n");
}

describe("readonly preset composition", () => {
  for (const id of ["comment-sicko", "readonly"]) {
    it(`mounts the readonly policy on the ${id} preset`, () => {
      expect(presetBlock(id)).toMatch(/- id: readonly-policy\r?\n\s+name: dsh-pstack\/readonly/);
    });
  }

  it("leaves the implementation preset writable", () => {
    expect(presetBlock("poteto-agent")).not.toContain("readonly-policy");
  });
});
