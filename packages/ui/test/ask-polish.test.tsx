// How Ask, its change cards, Changes and Safety read and move: values that keep their words whole, paths that wrap
// between folders, and cards that settle in rather than jump.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, render, screen, within } from "@testing-library/react";
import postcss from "postcss";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivityStep, Proposal } from "@rig/core";
import { demoCards, demoNativeCards, demoProposal, type AnyDemoCard } from "@rig/core/demo";
import { ChangeCards, type ChangeCardsProps } from "../src/components/change";
import { Activity } from "../src/pages/chat/Activity";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const stylesDir = join(dirname(fileURLToPath(import.meta.url)), "../src/styles/");
/** Each rule's declarations in one stylesheet, with the at-rules it sits in. */
function rules(file: string) {
  const out: { sel: string; at: string; decls: Record<string, string> }[] = [];
  postcss.parse(readFileSync(join(stylesDir, file), "utf8")).walkRules((r) => {
    if (r.parent?.type === "atrule" && /keyframes$/.test((r.parent as postcss.AtRule).name)) return;
    const at: string[] = [];
    for (let p: postcss.Node | undefined = r.parent; p; p = p.parent) if (p.type === "atrule") at.push((p as postcss.AtRule).params);
    out.push({ sel: r.selector, at: at.join(" "), decls: Object.fromEntries(r.nodes.filter((d) => d.type === "decl").map((d) => [(d as postcss.Declaration).prop, (d as postcss.Declaration).value])) });
  });
  return out;
}
/** The declarations every top-level rule for exactly this selector sets, later ones winning. */
const at = (file: string, sel: string, media = "") => Object.assign({}, ...rules(file).filter((r) => r.sel === sel && r.at === media).map((r) => r.decls)) as Record<string, string>;

const card = (key: string): AnyDemoCard => [...demoCards, ...demoNativeCards].find((c) => c.key === key)!;
function show(p: Proposal, more: Partial<ChangeCardsProps> = {}) {
  render(<ChangeCards proposal={p} previews={p.previews} pcName="Atlas" canApply onReviewFixes={vi.fn()} onDecline={vi.fn()} onCommandStep={vi.fn()} onSteps={vi.fn()} {...more} />);
}

beforeEach(() => { location.hash = ""; localStorage.clear(); });
afterEach(() => cleanup());

describe("a change card's values and paths", () => {
  it("puts a settings file's place over its values in the glance, so True → False reads on one line", () => {
    // In the glance's first column the place took the row and squeezed the values to a letter a line.
    expect(at("components.css", ".cc-glance .cc-edit")["grid-template-columns"]).toBe("minmax(0, 1fr)");
    expect(at("components.css", ".cc-glance .cc-values")["grid-column"]).toBe("1");
    // Elsewhere the values keep room for a word each side of the arrow.
    expect(at("components.css", ".cc-edit")["grid-template-columns"]).toMatch(/minmax\(min\(100%, 10em\), 1fr\)$/);
    expect(at("components.css", ".cc-values")["overflow-wrap"]).not.toBe("anywhere");
  });

  it("wraps a path between its folders, not inside a name", () => {
    show(demoProposal(card("fileEdit")));
    const where = screen.getByText((_, el) => el?.tagName === "CODE" && /^C:\\Users\\Sam/.test(el.textContent ?? ""));
    // The words are all still there, with a place to break after each backslash.
    expect(where.textContent).toBe("C:\\Users\\Sam\\AppData\\Local\\Pal\\Saved\\Config\\Windows\\GameUserSettings.ini");
    expect(where.querySelectorAll("wbr").length).toBe(9);
    const place = within(screen.getByRole("list", { name: "What changes" })).getAllByRole("listitem")[0].querySelector("code")!;
    expect(place.textContent).toBe("/Script/Engine.GameUserSettings › bUseVSync:");
    expect(place.querySelectorAll("wbr").length).toBe(3);
    // Breaks come only where a <wbr> is, so "Windows" isn't split as "Win" and "dows".
    expect(at("components.css", ".cc-claim")["overflow-wrap"]).toBe("break-word");
    expect(at("components.css", ".cc-list code")["overflow-wrap"]).toBe("break-word");
  });
});

describe("a card's buttons on a phone", () => {
  it("puts the foot's words on their own line and its buttons side by side on every card, Rig's fixes too", () => {
    // Only command cards had this, so the startup apps card put "Not now" beside its words and Review alone under them.
    expect(at("pages/chat.css", ".proposal-foot .faint", "(max-width: 760px)")["flex-basis"]).toBe("100%");
    expect(at("pages/chat.css", ".proposal-foot .btn", "(max-width: 760px)").flex).toBe("1");
  });
});

describe("what Rig is doing, step by step", () => {
  const steps = (n: number): ActivityStep[] => Array.from({ length: n }, (_, i) => ({ text: `Step ${i + 1}`, at: 0 }));
  it("fades a step in once as it arrives, not again as it turns done", () => {
    const all = steps(7);
    const { rerender, container } = render(<Activity steps={all.slice(0, 6)} live written={0} />);
    const rows = () => [...container.querySelectorAll("li")];
    const was = rows();
    expect(was.map((li) => li.textContent)).toEqual(["Step 2", "Step 3", "Step 4", "Step 5", "Step 6"]);
    rerender(<Activity steps={all} live written={0} />);
    const now = rows();
    expect(now.map((li) => li.textContent)).toEqual(["Step 3", "Step 4", "Step 5", "Step 6", "Step 7"]);
    // The step that was going on keeps its row, so nothing about it fades; only Step 7 is a new row.
    expect(now.slice(0, 4)).toEqual(was.slice(1));
    expect(was).not.toContain(now[4]);
    expect(now[4].className).toBe("now");
    // The fade belongs to a row arriving, whatever its state, not to a row turning done.
    expect(at("pages/chat.css", ".activity.working li").animation).toMatch(/^activity-in .*backwards$/);
    expect(rules("pages/chat.css").some((r) => r.sel.includes(":not(.now)") && r.decls.animation)).toBe(false);
  });
});
