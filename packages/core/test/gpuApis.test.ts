// What a graphics card can do, as the person reads it: GPU-Z's ticks and its Advanced pages, for Jason's RTX 3070 and an AMD laptop.
import { describe, expect, it } from "vitest";
import { cleanPartFacts, fieldsOf, sheetOf, withoutPrivate, type UnitFacts } from "../src";
import { fixtures } from "../src/demo";
import { gpuApiFacts } from "../src/demo/units/gpuApis";
import { rtx3070, rx6700m } from "./fixtures/units/gpuApis";

const groups = ["api", "directx", "video", "vulkan", "opencl", "cuda", "opengl"];
const sheet = (u: UnitFacts) => sheetOf(cleanPartFacts({ units: [u] }, 0).units[0]).groups.filter((g) => groups.includes(g.id));
const rows = (u: UnitFacts, id: string) => Object.fromEntries(sheet(u).find((g) => g.id === id)!.rows.map((r) => [r.label, r.text ?? r.say]));

describe("what a graphics card can do", () => {
  it("shows GPU-Z's ticks for an RTX 3070, each with its version", () => {
    expect(rows(rtx3070, "api")).toEqual({
      DirectX: "12 (12_2)", "Ray tracing": "DXR 1.1", Vulkan: "1.4", OpenGL: "4.6", OpenCL: "3.0", CUDA: "8.6", DirectCompute: "5.0", DirectML: "5.0", PhysX: "9.23.1019",
    });
  });
  it("says what another maker's card doesn't have, and why something couldn't be read", () => {
    const amd = rows(rx6700m, "api");
    expect([amd.DirectX, amd.CUDA, amd.PhysX]).toEqual(["12 (12_2)", "NVIDIA cards only", "NVIDIA cards only"]);
    expect(amd.Vulkan).toBe("The graphics driver stopped while Rig asked it about Vulkan");
    // One driver that crashed costs its own group and nothing else.
    expect(sheet(rx6700m).filter((g) => g.rows.some((r) => r.why === "failed")).map((g) => g.id)).toEqual(["api", "vulkan"]);
  });
  it("shows the details behind a press, with video formats by name and size", () => {
    expect(sheet(rtx3070).filter((g) => !g.deep).map((g) => g.id)).toEqual(["api"]);
    const video = rows(rtx3070, "video"), dx = rows(rtx3070, "directx"), cuda = rows(rtx3070, "cuda");
    expect([video["AV1 playback"], video["AV1 recording"], video["HEVC recording"]]).toEqual(["Up to 8192 × 8192", "Not in hardware", "Main, Main 10, up to 8192 × 8192"]);
    expect([dx["Shader model"], dx["Mesh shaders"], dx["GPU upload heaps"]]).toEqual(["6.8", "Tier 1", "Yes"]);
    expect([cuda["Multiprocessors (SMs)"], cuda.Clock, cuda["Constant memory"], cuda["Error correction (ECC)"]]).toEqual(["46", "1,725 MHz", "64 KB", "No"]);
  });
  it("leaves nothing out, on those two and on every demo PC", () => {
    const wanted = fieldsOf("gpu").groups.filter((g) => groups.includes(g.id)).flatMap((g) => g.fields.map((f) => f.id));
    expect(wanted.length).toBeGreaterThan(130);
    const demos = (["atlas", "pebble", "comet", "forge"] as const).flatMap((pc) => {
      const facts = gpuApiFacts(pc);
      expect(Object.keys(facts)).toEqual(fixtures[pc].inv.gpus.map((g) => g.name));
      return Object.values(facts);
    });
    for (const facts of [rtx3070.facts, rx6700m.facts, ...demos]) expect(wanted.filter((f) => !(f in facts))).toEqual([]);
  });
  it("keeps the long lists of extensions on the PC", () => {
    const [sent] = withoutPrivate([rtx3070]);
    expect(sent.facts["gpu.vk.extensions"]).toEqual({ why: "here" });
    expect(sent.facts["gpu.api.vulkan"]).toBe("1.4");
  });
});
