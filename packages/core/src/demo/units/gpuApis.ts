// What the demo PCs' graphics chips can do, shaped as the helper answers it (helper/RigHelper/GpuApis.cs). These are
// samples: the chips' own figures are the makers' published ones, the rest (memory sizes to the byte, extension lists
// cut to a few, Vulkan's and DirectX's long tables cut to some rows) is made up to look like a real read.

import type { FactValue, NoValue } from "../../sheet";

type Facts = Record<string, FactValue | NoValue>;
const no = (say: string): NoValue => ({ why: "unsupported", say });
const none = no("Not in hardware");
const list = (cols: string[], rows: (string | number | null)[][]) => ({ cols, rows });
const under = (prefix: string, facts: Facts): Facts => Object.fromEntries(Object.entries(facts).map(([k, v]) => [`gpu.${prefix}.${k}`, v]));

export interface Chip {
  name: string;
  driver: string;
  /** The highest feature level and shader model. */
  level: "12_1" | "12_2";
  model: string;
  /** DXR's version, when it traces rays. */
  rays?: string;
  workGraphs?: boolean;
  /** Side by side shader lanes. */
  lanes: string;
  memoryMb: number;
  /** Built into the processor, sharing its memory. */
  shared?: boolean;
  /** Decodes and records AV1. */
  av1: { plays: boolean; records: boolean };
  opencl: { platform: string; vendor: string; version: string; c: string; units: number; mhz: number; group: number; cacheKb: number };
  vulkan: string;
  cuda?: { capability: string; units: number; mhz: number; memMhz: number; bits: number; l2Mb: number; ratio: number };
}

const yes = (names: string[], but: string[] = []) => names.map((n): [string, string] => [n, but.includes(n) ? "No" : "Yes"]);

export function chipFacts(c: Chip): Facts {
  const nvidia = !!c.cuda, ultimate = c.level === "12_2";
  const tier = (on: boolean, t: string) => (on ? t : "Not supported");
  const driver = `${nvidia ? "NVIDIA" : c.name.includes("AMD") ? "AMD proprietary driver" : "Intel Corporation"} ${c.driver}`;
  const big = "8192 × 8192";
  const directx = under("dx", {
    level: c.level, model: c.model, raytracing: tier(!!c.rays, `Tier ${c.rays}`), mesh: tier(ultimate, "Tier 1"), vrs: tier(ultimate, `Tier 2, ${nvidia ? "16 × 16" : "8 × 8"} pixel tiles`),
    feedback: tier(ultimate, nvidia ? "Tier 0.9" : "Tier 1.0"), workgraphs: tier(!!c.workGraphs, "Tier 1.0"), indirect: c.workGraphs ? "Tier 1.1" : "Tier 1.0", binding: "Tier 3", heap: "Tier 2", uploadheaps: ultimate,
    tiled: ultimate ? "Tier 4" : "Tier 3", conservative: ultimate ? "Tier 3" : "Tier 2", rov: true, waves: c.lanes, doubles: !c.name.includes("Arc"), int64: true, float16: ultimate, views: nvidia ? "Tier 3" : "Tier 1", passes: "Tier 0",
    barycentrics: true, depthbounds: true, samples: "Tier 2", barriers: true, casting: true, root: "1.2", uma: !!c.shared, coherent: !!c.shared, address: nvidia ? "40 per resource, 40 per process" : "44 per resource, 44 per process",
    serialization: true, background: false, protected: true,
    more: list(["Feature", "Support"], [["Wave matrix multiply", "Not supported"], ...yes(["Extra shading rates (2 × 4, 4 × 2, 4 × 4)", "Shading rate per triangle from mesh shaders", "Derivatives in mesh and amplification shaders", "64-bit atomics on groupshared memory"], ultimate ? [] : ["Extra shading rates (2 × 4, 4 × 2, 4 × 4)", "Shading rate per triangle from mesh shaders", "Derivatives in mesh and amplification shaders"]),
      ["Minimum precision shaders", ultimate ? "16-bit" : "Full precision only"], ...yes(["Logic operations when blending", "Typed UAV loads of more formats", "Stencil value from the pixel shader", "Triangle fans", "Changing depth bias while drawing"], nvidia ? ["Stencil value from the pixel shader"] : [])]),
    "11.level": "12_1", "11.more": list(["Feature", "Support"], [["Command lists built by the driver", nvidia ? "Yes" : "No"], ["Making resources on several threads", "Yes"], ["Double precision shaders", c.name.includes("Arc") ? "No" : "Yes"], ["Tiled resources", "Tier 3"], ["Conservative rasterization", ultimate ? "Tier 3" : "Tier 2"], ["Rasterizer ordered views", "Yes"], ["Mapping default textures", c.shared ? "Yes" : "No"]]),
    "10.level": "10_1, shader model 4.1", "10.msaa": "8x",
    "9.shaders": "Pixel 3.0, vertex 3.0", "9.limits": "16384 × 16384 textures, 16x anisotropic filtering, 4 render targets",
    "9.more": list(["Feature", "Support"], [["Textures at once", 8], ["Vertex streams", 16], ...yes(["Separate alpha blending", "Two-sided stencil", "Anisotropic filtering when shrinking", "Scissor test"])]),
  });
  const av1 = c.av1.plays ? `Up to ${big}` : none;
  const video = under("video", {
    h264: "Up to 4096 × 4096", hevc: `Up to ${big}`, hevc10: `Up to ${big}`, hevcmore: nvidia && ultimate ? `Main 12, Main 4:4:4, Main 10 4:4:4, Main 12 4:4:4, up to ${big}` : c.name.includes("Arc") ? `Main 12, Main 10 4:2:2, Main 4:4:4, up to ${big}` : none,
    vp9: `Up to ${big}`, vp910: ultimate ? `Up to ${big}` : none, av1, av1more: none, vvc: no("Windows has no standard way for a card to say it plays H.266"), eightk: c.av1.plays ? "HEVC, VP9, AV1" : "HEVC, VP9",
    "encode.h264": "Main, High, up to 4096 × 4096", "encode.hevc": `Main, Main 10, up to ${big}`, "encode.av1": c.av1.records ? `Main, up to ${big}` : none,
    mpeg2: nvidia ? "Up to 1920 × 1088" : none, mpeg4: nvidia ? "Up to 1920 × 1088" : none, vc1: nvidia ? "Up to 1920 × 1088" : none, mvc: nvidia ? "Up to 4096 × 4096" : none, vp8: nvidia ? "Up to 4096 × 4096" : none, jpeg: c.name.includes("Arc") ? "Up to 16384 × 16384" : none,
    processor: ["Scaling", "Bob deinterlacing", "Adaptive deinterlacing", "Rotation", "Stereo 3D", "HDR10 metadata", "Noise reduction", "Edge enhancement"],
    profiles: list(["Decoder profile", "Largest picture"], [["H.264", "4096 × 4096"], ["HEVC Main", big], ["HEVC Main 10", big], ["VP9 Profile 0", big], ...(ultimate ? [["VP9 Profile 2 (10-bit)", big]] : []), ...(c.av1.plays ? [["AV1 Main", big]] : [])]),
  });
  const vulkan = under("vk", {
    version: c.vulkan, driver, conformance: "1.4.1.0", type: c.shared ? "Built into the processor" : "Its own card or chip",
    raytracing: c.rays ? "Ray tracing pipelines, Ray queries" : no("Not supported"), mesh: ultimate ? "Yes" : no("Not supported"),
    video: `H.264 decode, HEVC decode${c.av1.plays ? ", AV1 decode" : ""}, H.264 encode, HEVC encode${c.av1.records ? ", AV1 encode" : ""}`,
    subgroup: `${nvidia ? 32 : c.shared && c.name.includes("AMD") ? 64 : 32} lanes: basic, vote, arithmetic, ballot, shuffle, relative shuffle, clustered, quad`,
    heaps: list(["Heap", "Size", "Memory"], c.shared ? [["Heap 0", "8,192 MB", "The card's own"]] : [["Heap 0", `${(c.memoryMb - 154).toLocaleString("en-US")} MB`, "The card's own"], ["Heap 1", "16,309 MB", "Shared with the PC"]]),
    types: list(["Type", "Heap", "Properties"], [["Type 0", "Heap 0", "Device local"], ["Type 1", c.shared ? "Heap 0" : "Heap 1", "Host visible, Host coherent"], ["Type 2", c.shared ? "Heap 0" : "Heap 1", "Host visible, Host coherent, Host cached"]]),
    queues: list(["Queues", "How many", "What they do"], nvidia ? [["Family 0", 16, "Graphics, Compute, Transfer, Sparse binding"], ["Family 1", 2, "Transfer, Sparse binding"], ["Family 2", 8, "Compute, Transfer, Sparse binding"], ["Family 3", 1, "Transfer, Sparse binding, Video decode"], ["Family 4", 1, "Transfer, Sparse binding, Video encode"]] : [["Family 0", 1, "Graphics, Compute, Transfer, Sparse binding"], ["Family 1", 2, "Compute, Transfer, Sparse binding"], ["Family 2", 1, "Video decode"]]),
    features: list(["Feature", "Support"], [...yes(["geometryShader", "tessellationShader", "multiViewport", "samplerAnisotropy", "textureCompressionBC", "textureCompressionASTC_LDR", "shaderFloat64", "shaderInt64", "sparseBinding", "descriptorIndexing", "timelineSemaphore", "bufferDeviceAddress", "dynamicRendering", "synchronization2"], ["textureCompressionASTC_LDR", ...(c.name.includes("Arc") ? ["shaderFloat64"] : [])])]),
    limits: list(["Limit", "Value"], [["maxImageDimension2D", nvidia ? "32,768" : "16,384"], ["maxImageDimension3D", nvidia ? "16,384" : "2,048"], ["maxPushConstantsSize", "256"], ["maxComputeSharedMemorySize", nvidia ? "49,152" : "32,768"], ["framebufferColorSampleCounts", "1x, 2x, 4x, 8x"], ["maxSamplerAnisotropy", "16"], ["maxColorAttachments", "8"]]),
    extensions: ["VK_EXT_descriptor_indexing", ...(ultimate ? ["VK_EXT_mesh_shader"] : []), "VK_KHR_dynamic_rendering", ...(c.rays ? ["VK_KHR_ray_query", "VK_KHR_ray_tracing_pipeline"] : []), "VK_KHR_swapchain", "VK_KHR_video_decode_queue"],
    instance: ["VK_EXT_debug_utils", "VK_KHR_get_physical_device_properties2", "VK_KHR_surface", "VK_KHR_win32_surface"], layers: ["VK_LAYER_VALVE_steam_overlay"],
  });
  const o = c.opencl;
  const opencl = under("cl", {
    version: `OpenCL ${o.version}${nvidia ? " CUDA" : ""}`, platform: `${o.platform} by ${o.vendor}, OpenCL ${o.version}, full profile`, c: o.c, driver: c.driver, units: o.units, clock: o.mhz, group: nvidia ? "1,024 items, up to 1,024 × 1,024 × 64" : `${o.group} items, up to 1,024 × 1,024 × 1,024`,
    memory: c.memoryMb, alloc: Math.round(c.memoryMb / 4), local: `${nvidia ? 48 : 64} KB, its own`, constant: nvidia ? 0.0625 : Math.round(c.memoryMb / 4), cache: `${o.cacheKb.toLocaleString("en-US")} KB, ${nvidia ? 128 : 64} byte lines`,
    images: "2D up to 16384 × 16384, 3D up to 2048 × 2048 × 2048, 128 read and 64 written at once",
    precision: list(["Precision", "What it does"], [["Half", nvidia ? "Not supported" : "Denormals, infinity and NaN, round to nearest"], ["Single", "Denormals, infinity and NaN, round to nearest, round to zero, round to infinity, FMA"], ["Double", c.name.includes("Arc") ? "Not supported" : "Denormals, infinity and NaN, round to nearest, round to zero, round to infinity, FMA"]]),
    vectors: list(["Type", "Preferred", "Native"], ["char", "short", "int", "long", "half", "float", "double"].map((t) => [t, t === "half" && nvidia ? 0 : 1, t === "half" && nvidia ? 0 : 1])),
    queue: "Out of order, profiling", ecc: false, unified: !!c.shared, endian: "Little endian", extensions: ["cl_khr_byte_addressable_store", "cl_khr_fp64", "cl_khr_global_int32_base_atomics", "cl_khr_icd"],
  });
  const k = c.cuda, nv = no("NVIDIA cards only");
  const cudaNames = ["capability", "driver", "units", "clock", "memclock", "buswidth", "memory", "l2", "threads", "block", "grid", "shared", "constant", "registers", "ratio", "engines", "concurrent", "ecc", "model", "unified", "managed", "preemption", "timeout", "mode", "pci", "multi", "textures", "more"];
  const cuda = under("cuda", k ? {
    capability: k.capability, driver: "13.0", units: k.units, clock: k.mhz, memclock: k.memMhz, buswidth: `${k.bits} bit`, memory: c.memoryMb, l2: k.l2Mb, threads: "1,024 per block, 2,048 per multiprocessor, 32 per warp", block: "1,024 × 1,024 × 64", grid: "2,147,483,647 × 65,535 × 65,535",
    shared: "48 KB per block, 99 KB per multiprocessor", constant: 0.0625, registers: "65,536 per block, 65,536 per multiprocessor", ratio: `${k.ratio}:1`, engines: "2", concurrent: true, ecc: false, model: "WDDM, Windows' usual", unified: true, managed: true, preemption: true, timeout: true, mode: "Default, shared by programs", pci: "Bus 1, device 0, domain 0", multi: false,
    textures: list(["Texture or surface", "Largest"], [["1D texture", "131,072"], ["2D texture", "131,072 × 65,536"], ["3D texture", "16,384 × 16,384 × 16,384"], ["2D surface", "131,072 × 65,536"]]),
    more: list(["Feature", "Support"], [["Maps the PC's memory", "Yes"], ["Reads ordinary PC memory", "No"], ["Stream priorities", "Yes"]]),
  } : Object.fromEntries(cudaNames.map((n) => [n, nv])));
  const opengl = under("gl", {
    version: nvidia ? `4.6.0 NVIDIA ${c.driver}` : c.name.includes("AMD") ? "4.6.0 Compatibility Profile Context" : `4.6.0 - Build ${c.driver}`, shaders: nvidia ? "4.60 NVIDIA" : "4.60", vendor: nvidia ? "NVIDIA Corporation" : c.name.includes("AMD") ? "ATI Technologies Inc." : "Intel", renderer: nvidia ? `${c.name}/PCIe/SSE2` : c.name,
    limits: `${nvidia ? 32768 : 16384} × ${nvidia ? 32768 : 16384} textures, 8x multisampling, 32 textures at once, 8 draw buffers`, extensions: ["GL_ARB_bindless_texture", "GL_ARB_compute_shader", "GL_ARB_gl_spirv", "GL_KHR_debug"],
  });
  return {
    ...under("api", {
      directx: `12 (${c.level})`, raytracing: c.rays ? `DXR ${c.rays}` : no("Not supported"), vulkan: "1.4", opengl: "4.6", opencl: o.version, cuda: k ? k.capability : nv, directcompute: "5.0", directml: "5.0", physx: k ? "9.23.1019" : nv,
    }),
    ...directx, ...video, ...vulkan, ...opencl, ...cuda, ...opengl,
  };
}

const nvidiaCl = { platform: "NVIDIA CUDA", vendor: "NVIDIA Corporation", version: "3.0", c: "1.0, 1.1, 1.2, 3.0", group: 1024, cacheKb: 1288 };
const demo: Record<"atlas" | "pebble" | "comet" | "forge", Chip[]> = {
  atlas: [{ name: "NVIDIA GeForce RTX 4070 SUPER", driver: "565.90", level: "12_2", model: "6.8", rays: "1.1", workGraphs: true, lanes: "32 lanes", memoryMb: 12281, av1: { plays: true, records: true }, opencl: { ...nvidiaCl, units: 56, mhz: 2475 }, vulkan: "1.4.303", cuda: { capability: "8.9", units: 56, mhz: 2475, memMhz: 10501, bits: 192, l2Mb: 48, ratio: 64 } }],
  pebble: [{ name: "Intel Arc Graphics", driver: "32.0.101.6078", level: "12_2", model: "6.6", rays: "1.1", lanes: "8 to 32 lanes", memoryMb: 9104, shared: true, av1: { plays: true, records: true }, opencl: { platform: "Intel(R) OpenCL Graphics", vendor: "Intel(R) Corporation", version: "3.0", c: "1.0, 1.1, 1.2, 3.0", units: 128, mhz: 2250, group: 1024, cacheKb: 4096 }, vulkan: "1.4.303" }],
  comet: [
    { name: "AMD Radeon(TM) 780M Graphics", driver: "32.0.21025.1024", level: "12_2", model: "6.7", rays: "1.1", lanes: "32 to 64 lanes", memoryMb: 8176, shared: true, av1: { plays: true, records: true }, opencl: { platform: "AMD Accelerated Parallel Processing", vendor: "Advanced Micro Devices, Inc.", version: "2.0", c: "2.0", units: 6, mhz: 2700, group: 256, cacheKb: 32 }, vulkan: "1.4.308" },
    { name: "NVIDIA GeForce RTX 4060 Laptop GPU", driver: "581.42", level: "12_2", model: "6.8", rays: "1.1", workGraphs: true, lanes: "32 lanes", memoryMb: 8187, av1: { plays: true, records: true }, opencl: { ...nvidiaCl, units: 24, mhz: 2370 }, vulkan: "1.4.312", cuda: { capability: "8.9", units: 24, mhz: 2370, memMhz: 8001, bits: 128, l2Mb: 32, ratio: 64 } },
  ],
  forge: [{ name: "NVIDIA GeForce GTX 1080", driver: "565.90", level: "12_1", model: "6.7", rays: undefined, lanes: "32 lanes", memoryMb: 8191, av1: { plays: false, records: false }, opencl: { ...nvidiaCl, units: 20, mhz: 1733, cacheKb: 960 }, vulkan: "1.4.303", cuda: { capability: "6.1", units: 20, mhz: 1733, memMhz: 5005, bits: 256, l2Mb: 2, ratio: 32 } }],
};

/** What each graphics chip of a demo PC can do, by the chip's name in its inventory. */
export const gpuApiFacts = (pc: keyof typeof demo): Record<string, Facts> => Object.fromEntries(demo[pc].map((c) => [c.name, chipFacts(c)]));
