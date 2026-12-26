// Fake readings for the demo, shaped like what LibreHardwareMonitor reports,
// so the demo runs through exactly the same code as a real PC.

import type { Inventory, Sensor, Snapshot } from "../telemetry";
import { cpuLimit, mainDrive } from "../limits";
import { activityAt, weekFor, type Activity } from "./schedule";
import { demoLine } from "./units/network";
import { demoBattery, type DemoBattery } from "./battery";

/**
 * A slow swing over `period` ms. The time is first brought inside one turn: the sine of a number near a billion is
 * several times slower to work out, and a month of demo history takes thousands of readings.
 */
const wobble = (t: number, period: number, amp: number) => Math.sin((t % (TURN * period)) / period) * amp;
const TURN = 2 * Math.PI;
/** How fast a game warms the graphics card through, in minutes: most of the way in about an hour and a half. */
const WARM_UP_MIN = 35;
/**
 * Sensor ids, worked out once per PC: a PC reports its sensors in the same order every time, and the demo
 * reads every sensor thousands of times to make a month of history. The name is checked, so a different order only costs time.
 */
const ids = new WeakMap<Inventory, { dev: string; type: string; name: string; id: string }[]>();
const slug = (dev: string, type: string, name: string) => `/${dev}/0/${type}/${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;

/** A laptop's dedicated graphics chip wakes when something asks this much of the graphics, and sleeps again after. */
const WAKES_AT = 0.2;

/** How LibreHardwareMonitor names a chip, which isn't always how Windows does: AMD's driver drops the (TM). */
const sensorChipName = (name: string) => name.replace(/\(TM\)/g, "").replace(/\s+/g, " ").trim();

/**
 * Readings for a demo PC at a moment. It follows the PC's weekly schedule
 * unless told what it's doing; a game on its own means both parts flat out.
 */
export function simulate(inv: Inventory, t: number, opts: { game?: string | null; activity?: Activity; dust?: number; battery?: DemoBattery; /** °C the graphics card holds itself at or under, as a card at its limit does. */ hold?: number; /** Every sensor a real PC of this kind gives, for the pages that list them. History and recordings, worked out thousands of times, go without. */ full?: boolean } = {}): Snapshot {
  const laptop = inv.machine.kind === "laptop";
  const battery = laptop ? opts.battery ?? demoBattery(inv, t) : null;
  // On battery the laptop does what its day on battery says (demo/battery.ts), not its usual week.
  const act = opts.activity ?? (opts.game ? { cpu: 1, gpu: 1, game: opts.game } : battery?.activity ?? activityAt(weekFor(inv), t));
  const cpu = Math.min(act.cpu, 1), gpuLoad = Math.min(act.gpu, 1), load = Math.max(cpu, gpuLoad);
  const dust = opts.dust ?? 0;
  const amd = /amd|ryzen/i.test(inv.cpu.name);
  const s: Sensor[] = [];
  let known = ids.get(inv);
  if (!known) ids.set(inv, known = []);
  const idOf = (i: number, dev: string, type: string, name: string) => {
    const k = known[i];
    if (k && k.dev === dev && k.type === type && k.name === name) return k.id;
    return (known[i] = { dev, type, name, id: slug(dev, type, name) }).id;
  };
  /** `value` null: the part is there but has no reading now. `dev` tells apart two parts of one kind in the sensor id, as LibreHardwareMonitor's do. */
  const add = (hw: Sensor["hw"], hwName: string, type: Sensor["type"], name: string, value: number | null, max?: number, dev: string = hw) =>
    s.push({ id: idOf(s.length, dev, type, name), hw, hwName, type, name, value: value == null ? null : Math.round(value * 10) / 10, min: null, max: max ?? null });
  const pct = (v: number) => Math.max(0, Math.min(100, v));
  /** One of the readings Rig's own helper adds (helper ExtraSensors.cs), told apart by its id. */
  const extra = (hw: Sensor["hw"], hwName: string, type: Sensor["type"], name: string, value: number | null, text?: string, dev: string = hw) => {
    s.push({ id: idOf(s.length, `${dev}/rig`, type, name), hw, hwName, type, name, value: value == null ? null : Math.round(value * 1000) / 1000, min: null, max: null, ...(text && value != null ? { text } : {}) });
  };

  // The processor, named the way LibreHardwareMonitor names it: Ryzen reports one temperature per chiplet, Intel one per core.
  const gpu = inv.gpus.find((g) => !g.integrated);
  // A gaming laptop's processor and graphics chip share their heat pipes, so a game warms both.
  const cpuT = (laptop ? 52 : 42) + act.cpu * (laptop ? 30 : 22) + (laptop && gpu ? gpuLoad * 6 : 0) + wobble(t, 9000, 2.5);
  const cores = Math.min(inv.cpu.cores, 16);
  const smt = Math.min(2, Math.max(1, Math.round(inv.cpu.threads / inv.cpu.cores)));
  // On Intel's mixed chips clocks and temperatures are named by kind of core, and loads are counted straight through.
  const mixed = !amd && inv.cpu.threads > cores && inv.cpu.threads < cores * 2;
  const coreName = (i: number) => (!mixed ? `Core #${i}` : i <= 6 ? `P-Core #${i}` : `E-Core #${i - 6}`);
  const coreLoad = (i: number) => pct(4 + cpu * (88 - i * 5) + wobble(t + i * 1311, 2500, 6) + (i === 1 ? 6 : 0));
  add("cpu", inv.cpu.name, "temperature", amd ? "Core (Tctl/Tdie)" : "CPU Package", cpuT);
  if (amd) add("cpu", inv.cpu.name, "temperature", "CCD1 (Tdie)", cpuT - 3);
  else {
    for (let i = 1; i <= cores; i++) add("cpu", inv.cpu.name, "temperature", coreName(i), cpuT - 4 + (i <= 6 ? 2 : -3) + wobble(t + i * 733, 5000, 2));
    add("cpu", inv.cpu.name, "temperature", "Core Max", cpuT - 1);
  }
  add("cpu", inv.cpu.name, "load", "CPU Total", Math.min(100, 6 + cpu * 70 + wobble(t, 4000, 4)));
  for (let i = 1; i <= cores; i++) {
    const l = coreLoad(i);
    // On Intel's hybrid chips only the first six cores run two threads.
    const threads = amd || i <= 6 ? smt : 1;
    if (threads > 1) for (let k = 1; k <= threads; k++) add("cpu", inv.cpu.name, "load", `CPU Core #${i} Thread #${k}`, pct(l + (k === 1 ? 4 : -6)));
    else add("cpu", inv.cpu.name, "load", `CPU Core #${i}`, l);
  }
  add("cpu", inv.cpu.name, "load", "CPU Core Max", Math.max(...Array.from({ length: cores }, (_, i) => coreLoad(i + 1))));
  for (let i = 1; i <= cores; i++) add("cpu", inv.cpu.name, "clock", coreName(i), (inv.cpu.maxClockMhz ?? 4500) * (0.55 + cpu * 0.4) - (i > 6 && !amd ? 900 : 0) + wobble(t + i * 977, 3000, 120));
  if (amd) add("cpu", inv.cpu.name, "clock", "Bus Speed", 100);
  add("cpu", inv.cpu.name, "power", amd ? "Package" : "CPU Package", 18 + cpu * (laptop ? 28 : 70));
  add("cpu", inv.cpu.name, "power", "CPU Cores", 8 + cpu * (laptop ? 20 : 55));
  if (amd) for (let i = 1; i <= cores; i++) add("cpu", inv.cpu.name, "power", `Core #${i} (SMU)`, 0.6 + (coreLoad(i) / 100) * 7.5);
  add("cpu", inv.cpu.name, "voltage", amd ? "Core (SVI2 TFN)" : "CPU Core", 0.92 + cpu * 0.33 + wobble(t, 2000, 0.01));
  if (amd) add("cpu", inv.cpu.name, "voltage", "SoC (SVI2 TFN)", 1.05);

  // A laptop with a dedicated chip reports its built-in graphics too, before the dedicated chip as LibreHardwareMonitor
  // lists them (AMD's before NVIDIA's). The built-in chip draws the desktop and the browser; in a game it only passes the
  // dedicated chip's frames to the screen. Sharing the processor's chip, it runs about as warm.
  const igpu = laptop && gpu ? inv.gpus.find((g) => g.integrated) : undefined;
  const builtIn = !!igpu && act.chip === "built-in";
  const awake = !laptop || (gpuLoad >= WAKES_AT && !builtIn);
  if (igpu) {
    const name = sensorChipName(igpu.name), dev = `gpu-${igpu.vendor}-integrated`;
    // A game sent to the built-in chip keeps it near flat out.
    const busy = builtIn ? Math.min(1, 0.04 + act.gpu * 0.9 + cpu * 0.1) : awake ? 0.12 : Math.min(1, 0.04 + act.gpu * 3 + cpu * 0.15);
    add("gpu", name, "temperature", "GPU Core", cpuT - 3, undefined, dev);
    add("gpu", name, "load", "GPU Core", pct(busy * 100 + wobble(t, 2300, 2)), undefined, dev);
    add("gpu", name, "load", "D3D 3D", pct(busy * 92 + wobble(t, 2300, 2)), undefined, dev);
    add("gpu", name, "clock", "GPU Core", 800 + busy * 1900, undefined, dev);
    add("gpu", name, "power", "GPU Core", 1.5 + busy * 14, undefined, dev);
    add("gpu", name, "data", "D3D Shared Memory Used", 0.6 + busy * 1.4, undefined, dev);
  }
  if (gpu) {
    // In a game the card and the air in the case warm through over the first hour or so; dust raises where it settles.
    const soak = act.game && act.since != null ? 1 - Math.exp(-act.since / WARM_UP_MIN) : 1;
    // A laptop's chip has a small cooler of its own and no fans Windows can read: the laptop's fans cool it.
    const raw = laptop ? 42 + act.gpu * (24 + 10 * soak) + wobble(t, 7000, 1.5) : 36 + act.gpu * (30 + 14 * soak) + dust * (3 + 6 * soak) + wobble(t, 7000, 1.5);
    const gt = opts.hold != null ? Math.min(raw, opts.hold) : raw;
    // Asleep, the chip answers nothing but Windows' own 3D counter.
    const on = (v: number) => (awake ? v : null);
    add("gpu", gpu.name, "temperature", "GPU Core", on(gt));
    add("gpu", gpu.name, "temperature", "GPU Hot Spot", on(gt + (laptop ? 9 : 11)));
    if (!laptop) add("gpu", gpu.name, "temperature", "GPU Memory Junction", gt + 6 + gpuLoad * 8);
    add("gpu", gpu.name, "load", "GPU Core", on(3 + gpuLoad * 94));
    add("gpu", gpu.name, "load", "GPU Memory Controller", on(2 + gpuLoad * 48));
    add("gpu", gpu.name, "load", "GPU Video Engine", on(0));
    add("gpu", gpu.name, "load", "GPU Memory", on(14 + gpuLoad * 52));
    if (laptop) add("gpu", gpu.name, "load", "D3D 3D", awake ? 2 + gpuLoad * 92 : 0);
    add("gpu", gpu.name, "clock", "GPU Core", on(210 + gpuLoad * (laptop ? 2100 : 2400)));
    add("gpu", gpu.name, "clock", "GPU Memory", on(gpuLoad > 0.1 ? (laptop ? 8001 : 10501) : 405));
    if (!laptop) {
      add("gpu", gpu.name, "fan", "GPU Fan 1", gpuLoad > 0.5 ? 1900 + dust * 550 + wobble(t, 5000, 60) : 0, 3000);
      add("gpu", gpu.name, "fan", "GPU Fan 2", gpuLoad > 0.5 ? 1880 + dust * 550 + wobble(t, 5100, 60) : 0, 3000);
      add("gpu", gpu.name, "control", "GPU Fan 1", gpuLoad > 0.5 ? 52 + dust * 15 : 0);
    }
    add("gpu", gpu.name, "power", "GPU Package", on(laptop ? 9 + gpuLoad * 96 : 14 + gpuLoad * 206));
    add("gpu", gpu.name, "data", "GPU Memory Used", on(((gpu.vramMb ?? 8192) / 1024) * (0.14 + gpuLoad * 0.52)));
    add("gpu", gpu.name, "data", "GPU Memory Total", on((gpu.vramMb ?? 8192) / 1024));
  }

  if (!laptop) {
    add("board", inv.board.product, "temperature", "System", 34 + load * 10);
    add("board", inv.board.product, "temperature", "CPU", cpuT - 6);
    add("board", inv.board.product, "temperature", "VRM MOS", 38 + cpu * 18);
    add("board", inv.board.product, "temperature", "PCH", 46 + load * 4);
    add("board", inv.board.product, "voltage", "Vcore", 0.95 + cpu * 0.32 + wobble(t, 2100, 0.01));
    add("board", inv.board.product, "voltage", "+12V", 12.096 - load * 0.06);
    add("board", inv.board.product, "voltage", "+5V", 5.04 - load * 0.02);
    add("board", inv.board.product, "voltage", "+3.3V", 3.312);
    add("board", inv.board.product, "voltage", "CPU VDDIO / Memory", 1.35);
    add("board", inv.board.product, "voltage", "VBAT", 3.12);
    const front = 900 + load * 420;
    add("board", inv.board.product, "fan", "Fan #1", 760 + load * 420 + wobble(t, 6000, 30), 2000);
    add("board", inv.board.product, "fan", "Fan #2", front, 1800);
    add("board", inv.board.product, "fan", "Fan #3", front - 10, 1800);
    add("board", inv.board.product, "fan", "Fan #4", 820 + load * 230, 1800);
  } else {
    add("board", inv.board.product, "temperature", "Motherboard", 40 + load * 12);
    // A gaming laptop's fans answer the graphics chip too, and spin faster.
    const fan = gpu ? load : cpu, top = gpu ? 6400 : 5200;
    add("cooler", "Laptop fans", "fan", "Fan #1", 1800 + fan * (top - 2600), top);
    add("cooler", "Laptop fans", "fan", "Fan #2", 1760 + fan * (top - 2650), top);
  }

  const totalGb = inv.memory.totalMb / 1024;
  const memPct = (laptop ? 58 : 30) + load * 12 + wobble(t, 12000, 3);
  const usedGb = (totalGb * memPct) / 100;
  // As LibreHardwareMonitor lists them: Windows' virtual memory first, under the same names, counting what apps have
  // asked for against the memory and the page file together, so it reads more in use than the PC has.
  const pageGb = totalGb * 0.75, committedGb = usedGb * 1.5;
  add("memory", "Virtual Memory", "load", "Memory", (committedGb / (totalGb + pageGb)) * 100, undefined, "vram");
  add("memory", "Virtual Memory", "data", "Memory Used", committedGb, undefined, "vram");
  add("memory", "Virtual Memory", "data", "Memory Available", totalGb + pageGb - committedGb, undefined, "vram");
  add("memory", "Total Memory", "load", "Memory", memPct);
  add("memory", "Total Memory", "data", "Memory Used", usedGb);
  add("memory", "Total Memory", "data", "Memory Available", totalGb - usedGb);

  const disk = mainDrive(inv);
  // Each drive's sensors carry Windows' number for it, as LibreHardwareMonitor's do.
  const store = disk?.number ? `storage/${disk.number}` : "storage";
  if (disk) {
    const busyDisk = load * 30 + Math.max(0, wobble(t, 1700, 12));
    add("storage", disk.model, "temperature", "Temperature", 38 + load * 14, undefined, store);
    if (disk.media === "nvme") add("storage", disk.model, "temperature", "Temperature 2", 44 + load * 16, undefined, store);
    add("storage", disk.model, "load", "Used Space", 100 - ((inv.volumes[0]?.freeGb ?? 0) / (inv.volumes[0]?.sizeGb || 1)) * 100, undefined, store);
    add("storage", disk.model, "load", "Read Activity", busyDisk * 0.7, undefined, store);
    add("storage", disk.model, "load", "Write Activity", busyDisk * 0.3, undefined, store);
    add("storage", disk.model, "load", "Total Activity", busyDisk, undefined, store);
    add("storage", disk.model, "throughput", "Read Rate", busyDisk * 18e6, undefined, store);
    add("storage", disk.model, "throughput", "Write Rate", busyDisk * 6e6, undefined, store);
    if (disk.media === "nvme") {
      add("storage", disk.model, "level", "Available Spare", 100, undefined, store);
      add("storage", disk.model, "level", "Percentage Used", 100 - (disk.healthPercent ?? 98), undefined, store);
      add("storage", disk.model, "data", "Data Written", (disk.writtenTb ?? 12) * 1000, undefined, store);
    }
  }

  // The battery, named the way LibreHardwareMonitor names it: the rate and current are named for which way they go.
  if (battery && inv.battery) {
    const name = `${inv.machine.manufacturer} Battery`.trim();
    const w = battery.state === "plugged" ? 0 : battery.watts + (battery.state === "discharging" ? wobble(t, 4000, 0.6) + act.cpu * wobble(t, 1300, 1.5) : 0);
    const v = 14.8 + (battery.level / 100) * 2.4;
    const way = battery.state === "discharging" ? "Discharge" : battery.state === "charging" ? "Charge" : "Charge/Discharge";
    add("battery", name, "level", "Charge Level", battery.level);
    if (inv.battery.designWh && inv.battery.fullWh) add("battery", name, "level", "Degradation Level", 100 - (inv.battery.fullWh / inv.battery.designWh) * 100);
    add("battery", name, "voltage", "Voltage", v);
    add("battery", name, "power", `${way} Rate`, w);
    add("battery", name, "current", `${way} Current`, w / v);
  }

  if (opts.full) everySensor();
  return { at: t, sensors: s, game: act.game, elevated: true };

  /** The rest of what LibreHardwareMonitor and Rig's helper read, after the readings everything else follows, so those keep their places. */
  function everySensor() {
    const read = (hw: Sensor["hw"], type: Sensor["type"], name: string, on?: string) => s.find((x) => x.hw === hw && x.type === type && x.name === name && (!on || x.hwName === on))?.value ?? null;
    const c = inv.cpu.name, warm = Math.max(0, cpu - 0.92) > 0;
    const busy = (i: number) => coreLoad(i) / 100;
    const speeds = Array.from({ length: cores }, (_, i) => read("cpu", "clock", coreName(i + 1)) ?? 0);
    const naps = speeds.map((mhz, i) => mhz * Math.min(1, 0.02 + busy(i + 1) * 0.97)), nap = naps.reduce((a, b) => a + b, 0) / cores;
    // Windows' average since the last reading: between the steps the cores are set to.
    const ran = speeds.map((mhz, i) => mhz * (0.985 + 0.012 * Math.sin(t / 2300 + i * 1.3)));
    add("cpu", c, "clock", "CPU Clock", ran.reduce((a, b) => a + b, 0) / cores);
    ran.forEach((mhz, i) => add("cpu", c, "clock", `${coreName(i + 1)} Clock`, mhz));
    if (amd) {
      add("cpu", c, "clock", "Cores (Average)", speeds.reduce((a, b) => a + b, 0) / cores);
      add("cpu", c, "clock", "Cores (Average Effective)", nap);
      naps.forEach((mhz, i) => add("cpu", c, "clock", `Core #${i + 1} (Effective)`, mhz));
      const fast = Math.max(...inv.memory.modules.map((m) => m.speedMhz ?? 0)) / 2;
      add("cpu", c, "clock", "Fabric", 2000);
      add("cpu", c, "clock", "Uncore", fast);
      add("cpu", c, "clock", "Memory", fast);
      speeds.forEach((mhz, i) => add("cpu", c, "factor", `Core #${i + 1}`, mhz / 100));
      speeds.forEach((_, i) => add("cpu", c, "voltage", `Core #${i + 1} VID`, 0.95 + busy(i + 1) * 0.3));
      add("cpu", c, "temperature", "IOD Hotspot", 44 + cpu * 9);
      add("cpu", c, "temperature", "L3 (CCD1)", cpuT - 9);
      const watts = read("cpu", "power", "Package") ?? 0;
      add("cpu", c, "power", "CPU PPT", watts + 2);
      add("cpu", c, "current", "TDC", watts * 0.72);
      add("cpu", c, "current", "EDC", watts * 1.05);
    } else {
      const limit = cpuLimit(c);
      for (let i = 1; i <= cores; i++) { const at = read("cpu", "temperature", `Core #${i}`); add("cpu", c, "temperature", `Core #${i} Distance to TjMax`, at == null ? null : limit - at); }
      add("cpu", c, "clock", "Bus Speed", 100);
      speeds.forEach((_, i) => add("cpu", c, "voltage", `Core #${i + 1}`, 0.72 + busy(i + 1) * 0.45));
      add("cpu", c, "power", "CPU Memory", 0.8 + cpu * 1.6);
      add("cpu", c, "power", "CPU Platform", (read("cpu", "power", "CPU Package") ?? 0) + 9);
      extra("cpu", c, "state", "CPU Limit Reasons", warm ? 1 << 10 : 0, warm ? "Power limit" : "None");
      extra("cpu", c, "factor", "Cores Held Back", warm ? cores : 0);
      extra("cpu", c, "state", "Cores Too Hot", 0, "None");
      naps.forEach((mhz, i) => extra("cpu", c, "clock", `Core #${i + 1} (Effective)`, mhz));
      extra("cpu", c, "clock", "Cores (Average Effective)", nap);
      extra("cpu", c, "load", "CPU Utility", (nap / 1400) * 100);
      speeds.forEach((mhz, i) => extra("cpu", c, "factor", `Core #${i + 1} Multiplier`, Math.round(mhz / 100)));
    }

    const builtInChip = inv.gpus.find((g) => g.integrated);
    if (builtInChip && !gpu) {
      // A laptop with only the processor's graphics.
      const name = builtInChip.name, dev = `gpu-${builtInChip.vendor}-integrated`, works = Math.min(1, 0.04 + act.gpu * 0.9 + cpu * 0.1);
      add("gpu", name, "temperature", "GPU Core", cpuT - 5, undefined, dev);
      add("gpu", name, "clock", "GPU Core", 400 + works * 1800, undefined, dev);
      add("gpu", name, "voltage", "GPU Core", 0.62 + works * 0.3, undefined, dev);
      add("gpu", name, "power", "GPU Power", 0.4 + works * 15, undefined, dev);
      for (const [engine, share] of [["D3D 3D", 1], ["D3D Copy", 0.1], ["D3D Video Decode", 0.2], ["D3D Video Processing", 0.05]] as const) add("gpu", name, "load", engine, pct(works * share * 100), undefined, dev);
      add("gpu", name, "data", "D3D Shared Memory Used", 0.7 + works * 1.8, undefined, dev);
    } else if (igpu) {
      const name = sensorChipName(igpu.name), dev = `gpu-${igpu.vendor}-integrated`, works = (read("gpu", "load", "GPU Core", name) ?? 0) / 100;
      add("gpu", name, "clock", "GPU SoC", 600 + works * 600, undefined, dev);
      add("gpu", name, "voltage", "GPU Core", 0.7 + works * 0.35, undefined, dev);
      add("gpu", name, "voltage", "GPU SoC", 0.75, undefined, dev);
      add("gpu", name, "load", "D3D Copy", pct(works * 8), undefined, dev);
      add("gpu", name, "load", "D3D Video Decode", pct(works * 20), undefined, dev);
      add("gpu", name, "data", "D3D Dedicated Memory Used", 0.3 + works * 0.2, undefined, dev);
      extra("gpu", name, "clock", "GPU Fabric", 1600 + works * 600, undefined, dev);
    }
    if (gpu) {
      const name = gpu.name, on = (v: number) => (awake ? v : null), watts = read("gpu", "power", "GPU Package", name) ?? 0, most = laptop ? 115 : 220;
      const mhz = read("gpu", "clock", "GPU Memory", name) ?? 0, gb = (gpu.vramMb ?? 8192) / 1024, used = read("gpu", "data", "GPU Memory Used", name) ?? 0;
      const volts = 0.7 + gpuLoad * 0.35;
      add("gpu", name, "load", "GPU Bus", on(gpuLoad * 18));
      add("gpu", name, "load", "GPU Power", on((watts / most) * 100));
      add("gpu", name, "clock", "GPU Video", on(1200 + gpuLoad * 900));
      add("gpu", name, "throughput", "GPU PCIe Rx", on(2e6 + gpuLoad * 2.4e9));
      add("gpu", name, "throughput", "GPU PCIe Tx", on(1e6 + gpuLoad * 3.1e8));
      add("gpu", name, "data", "GPU Memory Free", on(gb - used));
      add("gpu", name, "data", "D3D Dedicated Memory Used", on(used * 0.93));
      add("gpu", name, "data", "D3D Shared Memory Used", on(0.1 + gpuLoad * 0.3));
      if (!laptop) add("gpu", name, "load", "D3D 3D", 2 + gpuLoad * 92);
      add("gpu", name, "load", "D3D Copy", awake ? gpuLoad * 6 : 0);
      if (!laptop) add("gpu", name, "control", "GPU Fan 2", gpuLoad > 0.5 ? 51 + dust * 15 : 0);
      // LibreHardwareMonitor's own, at the three decimals a voltage is worth.
      s.push({ id: idOf(s.length, "gpu", "voltage", "GPU Core Voltage"), hw: "gpu", hwName: name, type: "voltage", name: "GPU Core Voltage", value: awake ? Math.round(volts * 1000) / 1000 : null, min: null, max: null });
      extra("gpu", name, "clock", "GPU Memory Clock", on(mhz / (laptop ? 4 : 8)));
      const cap = gpuLoad < 0.1 ? [16, "Idle"] as const : watts > most * 0.98 ? [1, "Power limit"] as const : gpuLoad > 0.85 ? [4, "Reliability voltage"] as const : [0, "None"] as const;
      extra("gpu", name, "state", "PerfCap Reason", on(cap[0]), cap[1]);
      extra("gpu", name, "load", "GPU Video Encoder", on(0));
      extra("gpu", name, "load", "GPU Video Decoder", on(0));
      const state = gpuLoad > 0.5 ? 0 : gpuLoad > 0.1 ? 2 : 8, lanes = laptop ? 8 : 16, gen = gpuLoad > 0.1 ? 4 : 1;
      extra("gpu", name, "state", "Performance State", on(state), `P${state}`);
      extra("gpu", name, "state", "PCIe Link", on(gen * 100 + lanes), `PCIe x${lanes} ${gen === 1 ? "1.1" : `${gen}.0`}`);
      extra("gpu", name, "factor", "PCIe Replays", on(0));
      if (!laptop) {
        // A card like this has one 16-pin plug: most comes through it, the slot gives a little, and the chip takes about two thirds.
        const slot = 4 + gpuLoad * 14, plug = watts - slot, v12 = 12.12 - gpuLoad * 0.1;
        for (const [rail, w, v] of [["GPU Chip", watts * 0.64, v12], ["MVDDC", watts * 0.14, v12], ["PWR_SRC", watts * 0.97, v12], ["PCIe Slot", slot, v12 + 0.03], ["Power Plug #1", plug, v12 + 0.02]] as const) {
          extra("gpu", name, "power", `${rail} Power`, w);
          extra("gpu", name, "voltage", `${rail} Voltage`, v);
          extra("gpu", name, "current", `${rail} Current`, w / v);
        }
      }
    }

    extra("memory", "Total Memory", "data", "Page File Used", totalGb * 0.04 + load * 0.6);
    extra("memory", "Total Memory", "data", "Page File Total", pageGb);
    extra("memory", "Total Memory", "load", "Page File", ((totalGb * 0.04 + load * 0.6) / pageGb) * 100);
    // Task Manager's own counts, as Windows gives them (helper PerfSensors.cs).
    const procs = Math.round((laptop ? 214 : 236) + load * 14 + wobble(t, 60_000, 4)), upS = (t % (6 * 86_400_000)) / 1000;
    extra("cpu", inv.cpu.name, "factor", "Processes", procs);
    extra("cpu", inv.cpu.name, "factor", "Threads", Math.round(procs * 14.6 + load * 260 + wobble(t, 9000, 30)));
    extra("cpu", inv.cpu.name, "factor", "Handles", Math.round(procs * 455 + load * 9000 + wobble(t, 17_000, 900)));
    extra("cpu", inv.cpu.name, "load", "Kernel Time", pct(1.4 + cpu * 7 + wobble(t, 3100, 0.6)));
    extra("cpu", inv.cpu.name, "timespan", "Up Time", Math.round(upS));
    const freeGb = Math.max(0, totalGb - usedGb);
    extra("memory", "Total Memory", "data", "Cached", freeGb * 0.62);
    extra("memory", "Total Memory", "data", "Modified", 0.08 + load * 0.3);
    extra("memory", "Total Memory", "data", "Compressed", usedGb * (laptop ? 0.05 : 0.02));
    extra("memory", "Total Memory", "data", "Paged Pool", 0.52 + load * 0.1);
    extra("memory", "Total Memory", "data", "Non-paged Pool", 0.61 + load * 0.08);
    extra("memory", "Total Memory", "data", "Hardware Reserved", laptop ? 0.71 : 0.09);
    if (disk) {
      const slow = disk.media === "hdd" ? 9 : 0.3;
      extra("storage", disk.model, "factor", "Response Time (ms)", slow * (1 + load * 1.6) + Math.abs(wobble(t, 1700, slow * 0.4)), undefined, store);
      extra("storage", disk.model, "factor", "Queue Length", Math.max(0, load * 0.7 + wobble(t, 1700, 0.08)), undefined, store);
    }
    // What the connected network adapter moves: a page or a song now and then, a download in a burst.
    const line = demoLine(inv.machine.id);
    if (line) {
      const burst = Math.max(0, wobble(t, 41_000, 1) + wobble(t + 900, 13_000, 0.7) - 0.75), down = 180_000 + (wobble(t, 5200, 1) + 1) * 260_000 + burst * 31e6, up = 24_000 + (wobble(t + 77, 4100, 1) + 1) * 30_000 + burst * 6e5;
      extra("network", line.name, "throughput", "Download Speed", down);
      extra("network", line.name, "throughput", "Upload Speed", up);
      extra("network", line.name, "data", "Data Downloaded", line.got);
      extra("network", line.name, "data", "Data Uploaded", line.sent);
      if (line.signal !== undefined) extra("network", line.name, "level", "Signal", Math.round(line.signal + wobble(t, 9000, 2)));
      extra("network", line.name, "factor", "Errors", 0);
    }
    // DDR5 sticks have a thermometer each. Soldered memory has none.
    // Numbered by the stick's place on the bus: a pair in the second and fourth slots is 1 and 3.
    if (!laptop) inv.memory.modules.forEach((_, i) => add("memory", "DDR5 memory", "temperature", `DIMM #${i * 2 + 1}`, 41 + load * 9 + i, undefined, `memory/dimm/${i * 2 + 1}`));
    if (disk) {
      const drive = inv.volumes[0];
      if (drive) { add("storage", disk.model, "data", "Free Space", drive.freeGb, undefined, store); add("storage", disk.model, "data", "Total Space", disk.sizeGb, undefined, store); }
      if (disk.healthPercent != null) add("storage", disk.model, "level", "Life", disk.healthPercent, undefined, store);
      if (disk.readTb != null) add("storage", disk.model, "data", "Data Read", disk.readTb * 1000, undefined, store);
      if (disk.powerCycles != null) add("storage", disk.model, "factor", "Power On Count", disk.powerCycles, undefined, store);
      if (disk.powerOnHours != null) add("storage", disk.model, "factor", "Power On Hours", disk.powerOnHours, undefined, store);
    }
    if (battery && inv.battery) {
      const name = `${inv.machine.manufacturer} Battery`.trim(), full = inv.battery.fullWh, rate = battery.state === "discharging" ? battery.watts : 0;
      if (inv.battery.designWh) add("battery", name, "energy", "Designed Capacity", inv.battery.designWh * 1000);
      if (full) { add("battery", name, "energy", "Fully-Charged Capacity", full * 1000); add("battery", name, "energy", "Remaining Capacity", full * battery.level * 10); }
      if (full && rate > 0) add("battery", name, "timespan", "Remaining Time (Estimated)", ((full * battery.level) / 100 / rate) * 3600);
    }
  }
}
