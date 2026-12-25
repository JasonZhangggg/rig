// Two real PCs' graphics as the helper answers what they can do. Jason's RTX 3070 (GPU-Z ticks every box and reads
// DirectX 12 (12_2), OpenGL 4.6), and a laptop with only an AMD chip whose Vulkan crashed while it was asked. The
// long tables are cut short and the sizes to the megabyte are made up.
import type { UnitFacts } from "../../../src";
import { chipFacts } from "../../../src/demo/units/gpuApis";

export const rtx3070: UnitFacts = {
  part: "gpu", id: "PCI\\VEN_10DE&DEV_2484&SUBSYS_146B10DE&REV_A1\\4&2E2F9F3&0&0008", name: "NVIDIA GeForce RTX 3070", main: true,
  facts: chipFacts({
    name: "NVIDIA GeForce RTX 3070", driver: "621.47", level: "12_2", model: "6.8", rays: "1.1", workGraphs: true, lanes: "32 lanes", memoryMb: 8191, av1: { plays: true, records: false },
    opencl: { platform: "NVIDIA CUDA", vendor: "NVIDIA Corporation", version: "3.0", c: "1.0, 1.1, 1.2, 3.0", units: 46, mhz: 1725, group: 1024, cacheKb: 1288 }, vulkan: "1.4.312",
    cuda: { capability: "8.6", units: 46, mhz: 1725, memMhz: 7001, bits: 256, l2Mb: 4, ratio: 64 },
  }),
};

const crashed = { why: "failed", say: "The graphics driver stopped while Rig asked it about Vulkan" } as const;
const amd = chipFacts({
  name: "AMD Radeon RX 6700M", driver: "25.10.2", level: "12_2", model: "6.7", rays: "1.1", lanes: "32 to 64 lanes", memoryMb: 10224, av1: { plays: true, records: false },
  opencl: { platform: "AMD Accelerated Parallel Processing", vendor: "Advanced Micro Devices, Inc.", version: "2.0", c: "2.0", units: 36, mhz: 2400, group: 256, cacheKb: 16 }, vulkan: "1.4.308",
});
export const rx6700m: UnitFacts = {
  part: "gpu", id: "PCI\\VEN_1002&DEV_73DF&SUBSYS_04881043&REV_C3\\6&1", name: "AMD Radeon RX 6700M", main: true,
  facts: Object.fromEntries(Object.entries(amd).map(([k, v]) => [k, k.startsWith("gpu.vk.") || k === "gpu.api.vulkan" ? crashed : v])),
};
