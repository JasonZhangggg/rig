// How Rig shows a wait: grey words with a light passing over them, the same in Ask, Logs, Games and the manuals, and
// only after a moment, so a quick read never flashes them.
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, render, screen } from "@testing-library/react";
import postcss from "postcss";
import { afterEach, describe, expect, it } from "vitest";
import { Loading } from "../src/components/Loading";
import { ChartNote } from "../src/chart";

const styles = join(dirname(fileURLToPath(import.meta.url)), "../src/styles/");
const decls = (file: string, sel: string) => {
  const out: Record<string, string> = {};
  postcss.parse(readFileSync(join(styles, file), "utf8")).walkRules((r) => {
    if (r.selector === sel && r.parent?.type === "root") r.walkDecls((d) => { out[d.prop] = d.value; });
  });
  return out;
};

describe("a wait", () => {
  afterEach(cleanup);
  it("names what Rig is loading, as a status, with the passing light", () => {
    render(<Loading>Loading your games…</Loading>);
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Loading your games…");
    expect(status.querySelector(".shimmer")?.textContent).toBe("Loading your games…");
  });

  it("comes in only after 150ms, so a quick read never flashes it", () => {
    expect(decls("components.css", ".loading").animation).toBe("loading-in 200ms var(--ease-out) 150ms backwards");
  });

  it("looks the same in a chart still loading, and stays plain when the chart simply has nothing", () => {
    const { rerender } = render(<ChartNote busy>Loading readings…</ChartNote>);
    expect(screen.getByRole("status").querySelector(".shimmer")?.textContent).toBe("Loading readings…");
    rerender(<ChartNote>Nothing logged in this stretch.</ChartNote>);
    expect(screen.getByRole("status").querySelector(".shimmer")).toBeNull();
  });

  it("keeps the light and the delay on separate elements, since one animation would cancel the other", () => {
    const src = join(styles, "..");
    const files = execSync("git ls-files '*.tsx'", { cwd: src, encoding: "utf8" }).split("\n").filter(Boolean);
    const both = files.filter((f) => /className="[^"]*\bloading\b[^"]*\bshimmer\b|className="[^"]*\bshimmer\b[^"]*\bloading\b/.test(readFileSync(join(src, f), "utf8")));
    expect(both).toEqual([]);
  });

  it("has no bouncing dots left anywhere", () => {
    for (const f of ["components.css", "pages/chat.css"]) expect(readFileSync(join(styles, f), "utf8")).not.toMatch(/\.typing\b|rig-dot/);
  });
});
