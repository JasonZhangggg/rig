// The pin map a person sees when they pick a front panel header: which pin is which, laid out as the manual draws it,
// or, for a board whose maker wires it its own way, where to look instead.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type * as ThreeModule from "three";

// A renderer without WebGL that remembers, for each frame, whether shadows were cast.
const gl = vi.hoisted(() => ({ renderers: [] as { frames: boolean[] }[] }));
vi.mock("three", async (real) => {
  const THREE = await real<typeof ThreeModule>();
  class FakeRenderer {
    domElement = document.createElement("canvas");
    shadowMap = { enabled: false, autoUpdate: true, needsUpdate: false, type: 0 };
    info = { render: { triangles: 0, calls: 0 } };
    debug = { checkShaderErrors: false };
    frames: boolean[] = [];
    constructor() {
      gl.renderers.push(this);
      return new Proxy(this, { get: (t, k) => (k in t ? t[k as keyof FakeRenderer] : () => {}) });
    }
    render() {
      this.frames.push(this.shadowMap.enabled && (this.shadowMap.autoUpdate || this.shadowMap.needsUpdate));
      this.shadowMap.needsUpdate = false;
    }
  }
  class FakePMREM { fromScene() { return { texture: new THREE.Texture() }; } dispose() {} }
  return { ...THREE, WebGLRenderer: FakeRenderer, PMREMGenerator: FakePMREM };
});
vi.mock("../src/styles/index.css", () => ({}));

const { createBoardScene } = await import("../src/boardScene");
const { resolveBuild } = await import("@rig/core");

let host: HTMLElement;
beforeEach(() => {
  gl.renderers = [];
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
  host = document.createElement("div");
  document.body.appendChild(host);
});
afterEach(() => { host.remove(); vi.unstubAllGlobals(); });

const pick = (manufacturer: string, product: string) => {
  const board = resolveBuild({ board: { manufacturer, product } }).board;
  const view = createBoardScene(host, board);
  view.highlight({ id: "fp" });
  const card = host.querySelector<HTMLElement>(".pinout")!;
  return { view, card };
};
const text = (els: NodeListOf<Element>) => [...els].map((e) => e.textContent);

it("shows which front panel pin is which on an ASRock board, LEDs and switches where the manual has them", () => {
  const { view, card } = pick("ASRock", "H670M Pro RS");
  expect(card.hidden).toBe(false);
  expect(card.querySelector(".po-name")!.textContent).toBe("PANEL1");
  expect(text(card.querySelectorAll(".po-tag.is-above"))).toEqual(["Power LED", "Power switch"]);
  expect(text(card.querySelectorAll(".po-tag.is-below"))).toEqual(["HDD LED", "Reset"]);
  // Pin 1 sits in the bottom row, nearest the board's edge.
  const first = card.querySelector<HTMLElement>(".po-pin.is-first")!;
  expect(first.style.gridRow).toBe("3");
  expect(first.style.gridColumn).toBe("1");
  expect(card.querySelector(".po-note")!.textContent).toMatch(/^ASRock's layout for this header\./);
  view.dispose();
});

it("says to check the manual for a board whose maker wires the front panel its own way", () => {
  const { view, card } = pick("ASUS", "PRIME B760M-A");
  expect(card.hidden).toBe(false);
  expect(card.querySelector(".po-name")!.textContent).toBe("PANEL");
  expect(card.querySelectorAll(".po-pin")).toHaveLength(0);
  expect(card.querySelector(".po-note")!.textContent).toBe(
    "ASUS wires this header its own way, so Rig can't say which pin is which. Your board's manual shows it on its front panel page, with pin 1 drawn square.",
  );
  view.dispose();
});
