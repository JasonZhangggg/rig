// Rig Setup's window (apps/setup/ui/index.html): what a person using the keyboard gets as it moves between screens.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const file = join(dirname(fileURLToPath(import.meta.url)), "../../../apps/setup/ui/index.html");

function open() {
  const dom = new JSDOM(readFileSync(file, "utf8"), { runScripts: "dangerously", pretendToBeVisual: true, url: "http://localhost/" });
  const w = dom.window;
  return { w, doc: w.document };
}

describe("Rig Setup", () => {
  // Pressing Install swapped the screen out from under the focused button, so focus fell to the page and the next Tab
  // started over at the title bar.
  it("moves focus to the new screen's heading when the screen changes", () => {
    const { w, doc } = open();
    w.rig.preview("welcome");
    const install = doc.querySelector("main .btn.primary");
    install.focus();
    expect(doc.activeElement).toBe(install);
    w.rig.preview("working");
    expect(doc.activeElement).not.toBe(doc.body);
    expect(doc.activeElement?.tagName).toBe("H1");
    expect(doc.activeElement?.textContent).toBe("Installing Rig");
    w.rig.preview("done");
    expect(doc.activeElement?.tagName).toBe("H1");
  });

  it("leaves focus alone while it is in the title bar", () => {
    const { w, doc } = open();
    w.rig.preview("welcome");
    const min = doc.getElementById("min");
    min.focus();
    w.rig.preview("working");
    expect(doc.activeElement).toBe(min);
  });

  // The first Tab after the window opened went to Minimize in the title bar, not to Install.
  it("takes the first Tab to the screen's main button", () => {
    const { w, doc } = open();
    const tab = () => doc.activeElement.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    for (const [name, label] of [["welcome", "Install"], ["update", "Update"], ["uninstall", "Uninstall"], ["error", "Try again"]]) {
      w.rig.preview(name);
      doc.activeElement.blur();
      expect(doc.activeElement).toBe(doc.body);
      tab();
      expect(doc.activeElement?.textContent, name).toBe(label);
    }
    // From a new screen's heading too: after Install, the done screen's first Tab is Open Rig.
    w.rig.preview("welcome");
    doc.querySelector("main .btn.primary").focus();
    w.rig.preview("done");
    expect(doc.activeElement?.tagName).toBe("H1");
    tab();
    expect(doc.activeElement?.textContent).toBe("Open Rig");
    // Once on a control, Tab is left to the browser.
    const before = doc.activeElement;
    expect(tab()).toBe(true);
    expect(doc.activeElement).toBe(before);
  });

  // Tab from the main button, the last control, fell to the page and the next Tab took it straight back to the main
  // button, so Minimize, Close, Cancel and the switches could only be reached backwards.
  it("lets Tab go on round the window after the main button", () => {
    const { w, doc } = open();
    const tab = () => doc.activeElement.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    w.rig.preview("welcome");
    doc.activeElement.blur();
    tab();
    expect(doc.activeElement?.textContent).toBe("Install");
    // The browser moves on past the last control to the page itself; the next Tab is the browser's again.
    doc.activeElement.blur();
    expect(tab()).toBe(true);
    expect(doc.activeElement).toBe(doc.body);
  });

  // A switch that was on was graphite here and blue in the app's Settings.
  it("draws a switch that's on in Rig's blue with the white knob, in light and dark", () => {
    const css = readFileSync(file, "utf8").match(/<style>([\s\S]*?)<\/style>/)[1];
    const on = new Map();
    postcss.parse(css).walkRules((rule) => { if (rule.selector.startsWith('[aria-checked="true"] > .switch')) rule.walkDecls((d) => { on.set(`${rule.selector} ${d.prop}`, d.value); }); });
    expect(on.get('[aria-checked="true"] > .switch background')).toBe("var(--accent)");
    // The knob stays paper white: it isn't recoloured when on, and --paper doesn't turn with the theme.
    expect(on.get('[aria-checked="true"] > .switch::after background')).toBeUndefined();
    expect(css).toMatch(/\.switch::after \{[^}]*background: var\(--paper\)/);
    expect(css.split("prefers-color-scheme: dark")[1]).not.toMatch(/--paper:/);
  });

  // The bar was black in the setup window, and in some places in the app, and blue in the rest of Rig.
  it("draws every bar that fills as work gets done in Rig's blue", () => {
    const css = readFileSync(file, "utf8").match(/<style>([\s\S]*?)<\/style>/)[1];
    expect(css).toMatch(/\.meter i \{[^}]*background: var\(--accent\)/);
    const page = (name) => readFileSync(join(dirname(file), `../../../packages/ui/src/styles/${name}.css`), "utf8");
    for (const [name, sel] of [["pages/logs", ".rec-progress .bar i"], ["pages/logs", ".rl-bar i"], ["pages/manuals", ".mn-progress .bar i"], ["pages/chat", ".plan-meter i.m-now"],
      ["pages/drives", ".mr-arriving"], ["pages/test", ".pt-progress i"], ["pages/lively-tuning", ".tu-bar i"], ["waiting", ".dl-bar i"], ["shell", ".fp-ring circle + circle"]]) {
      const found = [];
      postcss.parse(page(name)).walkRules((r) => { if (r.selector === sel) r.walkDecls(/^(background|stroke)$/, (d) => { found.push(d.value); }); });
      expect(found, sel).toEqual(["var(--hi)"]);
    }
  });

  // The X was switched off while setup worked, so a setup that hung couldn't be closed.
  it("closes at any time: at once, or after one question while Rig is half installed", () => {
    const { w, doc } = open();
    const sent = [];
    w.ipc = { postMessage: (m) => sent.push(JSON.parse(m).type) };
    const x = doc.getElementById("x");
    w.rig.preview("welcome");
    x.click();
    expect(sent.splice(0)).toEqual(["close"]);

    w.rig.preview("working");
    expect(x.disabled).toBe(false);
    x.click();
    expect(sent).toEqual([]);
    expect(doc.querySelector(".foot").textContent).toContain("Rig may not open until you run setup again.");
    doc.getElementById("stay").click();
    expect(sent.splice(0)).toEqual(["stay"]);
    expect(doc.getElementById("stop")).toBeNull();
    x.click();
    doc.getElementById("stop").click();
    expect(sent.splice(0)).toEqual(["stop"]);

    // Rig is in place and only the recorder is left: nothing to ask.
    w.rig.preview("done");
    w.rig.preview("recorder");
    x.click();
    expect(sent.splice(0)).toEqual(["stop"]);

    // It came whole while the question was up.
    w.rig.preview("done");
    w.rig.preview("working");
    x.click();
    w.rig.preview("recorder");
    expect(doc.getElementById("stop")).toBeNull();
  });

  it("says when a step takes long, and what to do when the recorder didn't finish", () => {
    const { w, doc } = open();
    w.rig.preview("recorder");
    expect(doc.querySelector(".step").textContent).toContain("Rig is installed, so you can close this window.");
    w.rig.preview("recorder-unfinished");
    expect(doc.querySelector("main").textContent).toContain("Restart the PC, then run this setup again.");
  });

  // Install was a capsule beside the app's rounded-rectangle buttons.
  it("draws every button as a rounded rectangle, like the app's", () => {
    const css = readFileSync(file, "utf8").match(/<style>([\s\S]*?)<\/style>/)[1];
    const r = new Map();
    postcss.parse(css).walkRules((rule) => { if (rule.parent?.type === "root") rule.walkDecls("border-radius", (d) => { r.set(rule.selector, d.value); }); });
    expect(r.get(".btn")).toBe("var(--r-btn)");
    for (const sel of [".btn.primary", ".btn.danger"]) expect(r.get(sel), sel).toBeUndefined();
    expect(css).toMatch(/--r-btn:\s*8px/);
  });
});
