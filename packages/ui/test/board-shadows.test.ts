// The board close-up casts its shadows once and again only when something on it moves. A header's pins grow when
// their name is pointed at on the pin map, so their shadows are cast again with them.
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

const { createBoardScene, pinGroups } = await import("../src/boardScene");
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

it("casts the pins' shadows again when a run of pins grows on the pin map", async () => {
  const board = resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board;
  const header = board.items.find((it) => it.pins && pinGroups(it).length > 0)!;
  const view = createBoardScene(host, board);
  const r = gl.renderers[0];
  view.highlight({ id: header.id });
  await vi.waitFor(() => expect(r.frames.length).toBeGreaterThan(0));
  await new Promise((done) => setTimeout(done, 50));
  const from = r.frames.length;
  host.querySelector(".po-tag")!.dispatchEvent(new Event("pointerenter"));
  await vi.waitFor(() => expect(r.frames.length).toBeGreaterThan(from));
  expect(r.frames.slice(from)).toContain(true);
  view.dispose();
});

it("doesn't cast the shadows again when only the pointer or camera moves", async () => {
  const board = resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board;
  const view = createBoardScene(host, board);
  const r = gl.renderers[0];
  await vi.waitFor(() => expect(r.frames.length).toBeGreaterThan(0));
  await new Promise((done) => setTimeout(done, 50));
  const from = r.frames.length;
  view.hover([board.items[0].id]);
  await vi.waitFor(() => expect(r.frames.length).toBeGreaterThan(from));
  expect(r.frames.slice(from)).not.toContain(true);
  view.dispose();
});
