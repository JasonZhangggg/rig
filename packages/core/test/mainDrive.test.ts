// The PC's drive is the one Windows runs from, everywhere Rig names one drive: My PC, Home, Logs, the board and a shared report.
import { describe, expect, it } from "vitest";
import {
  boardUsage, drivesNow, resolveBuild, wearWords, buildPC, LocalClient, mainDrive, mainDriveSensor, MemoryStore, ownHistory, partByPart, recorded, shareReport,
  type Disk, type HelperLink, type HistoryPoint, type Inventory, type Sensor, type Snapshot, type Volume,
} from "../src";
import { fixtures } from "../src/demo";

const SEAGATE = "0X331111900329A0SEA000050000001T00025000";
/** The disks a real PC reported: an MX500 (D:), an Optane module with no volume, Windows on a Seagate NVMe (C:). */
const disks: Disk[] = [
  { model: "CT500MX500SSD1", media: "ssd", sizeGb: 500, number: 0, status: "healthy", healthPercent: 55 },
  { model: "INTEL MEMPEK1J016GAH", media: "nvme", sizeGb: 14, number: 1, status: "healthy", healthPercent: 100, pciVendor: "8086" },
  { model: SEAGATE, media: "nvme", sizeGb: 960, number: 2, status: "healthy", healthPercent: 100, pciVendor: "1bb1" },
];
const volumes: Volume[] = [{ letter: "C:", disk: 2, sizeGb: 893.2, freeGb: 720 }, { letter: "D:", label: "New Volume", disk: 0, sizeGb: 465.7, freeGb: 436.6 }];
const inv = (over: Partial<Inventory> = {}): Inventory => ({ ...structuredClone(fixtures.forge.inv), disks, volumes, ...over });

const temp = (id: string, hwName: string, value: number): Sensor => ({ id, hw: "storage", hwName, type: "temperature", name: "Composite Temperature", value, min: null, max: null });
const mx = temp("/ssd/0/temperature/0", "CT500MX500SSD1", 33), optane = temp("/nvme/1/temperature/0", "INTEL MEMPEK1J016GAH", 47), seagate = temp("/nvme/2/temperature/0", SEAGATE, 41);
const snap = (at: number, sensors = [mx, optane, seagate], game: string | null = null): Snapshot => ({ at, elevated: true, game, sensors });

describe("the PC's drive", () => {
  it("is the one Windows runs from, not an idle Optane module", () => {
    const pc = buildPC(inv(), snap(0), null);
    expect(pc.parts!.ssd).toMatchObject({ name: "Seagate NVMe SSD 960 GB", temp: 41 });
    expect(pc.parts!.ssd.specs).toContainEqual(["Free", "720 GB on C:"]);
    // The same drive the storage map leads with, and the one the board shows as Windows'.
    expect(pc.drives![0]).toMatchObject({ model: pc.parts!.ssd.name, system: true, temp: 41 });
    expect(pc.board!.drives.filter((d) => d.system).map((d) => d.model)).toEqual(["Seagate NVMe SSD"]);
    const line = shareReport({ pc, events: [], drivers: null, changes: [], now: 0 } as never, ["parts"]).markdown.split("\n").find((l) => l.startsWith("| Storage"))!;
    expect(line).toMatch(/Seagate NVMe SSD 960 GB/);
    expect(line).not.toMatch(/MEMPEK/);
  });

  // On a board with one M.2 slot the Slots list and the Storage page put different drives in it, and said "1 of 1 in use".
  it("is in the board's one M.2 slot on every page, with the Optane module probably on a card, said as a guess", () => {
    const pc = buildPC(inv(), snap(0), null);
    const board = resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board;
    const one = { ...board, items: board.items.filter((i) => i.kind !== "m2" || i.name === "M2_1") };
    const slots = boardUsage(one, pc.board!).find((g) => g.key === "m2")!;
    expect(slots.drives!.map((d) => [d.name, d.slot])).toEqual([["Seagate NVMe SSD", "M2_1"], ["Intel Optane Memory M10", "probably on a card"]]);
    expect(slots.note).toMatch(/^Windows doesn't say which of these 2 is in the board's one M\.2 slot\. Rig's guess is Seagate NVMe SSD there, and Intel Optane/);
    expect(drivesNow(pc.drives!, one).map((d) => [d.short, d.slot, !!d.slotGuessed])).toEqual([["960 GB NVMe SSD", "M2_1", true], ["MX500 500 GB", "Drive bay", false], ["Optane Memory M10 14 GB", "probably on a card", true]]);
  });

  it("says why an SSD with 55% life left is healthy", () => {
    const mx500 = buildPC(inv(), snap(0), null).drives!.find((d) => /MX500/.test(d.model))!;
    expect(mx500.health.text).toBe("Healthy");
    expect(wearWords(mx500.lifeLeft)!.long).toMatch(/^55% of the writing it's rated for is left\. That's wear from use, not a fault\./);
    // Nothing to explain on a nearly new one, and Rig's own finding says it below 20%.
    for (const n of [undefined, 97, 80, 19]) expect(wearWords(n)).toBeNull();
  });

  it("is the SATA SSD when Windows is on it, beside a faster games drive", () => {
    const pc = buildPC(inv({
      disks: [{ model: "CT500MX500SSD1", media: "ssd", sizeGb: 500, number: 0 }, { model: "Samsung SSD 990 PRO 2TB", media: "nvme", sizeGb: 2000, number: 1 }],
      volumes: [{ letter: "C:", disk: 0, sizeGb: 465, freeGb: 200 }, { letter: "D:", disk: 1, sizeGb: 1862, freeGb: 900 }],
    }), null, null);
    expect(pc.parts!.ssd.name).toBe("Crucial MX500 500 GB");
  });

  it("falls back past the Optane module and USB drives when Windows doesn't say where C: is", () => {
    const loose = [{ letter: "C:", sizeGb: 893, freeGb: 720 }];
    expect(mainDrive({ disks, volumes: loose })!.model).toBe(SEAGATE);
    expect(mainDrive({ disks: disks.slice(0, 2), volumes: loose })!.model).toBe("CT500MX500SSD1");
    expect(mainDrive({ disks: [{ ...disks[2], external: true }, disks[0]], volumes: [] })!.model).toBe(SEAGATE);
    expect(mainDrive({ disks: [disks[1]], volumes: [] })!.model).toBe("INTEL MEMPEK1J016GAH");
    expect(mainDrive({ disks: [], volumes: [] })).toBeUndefined();
  });

  it("calls the module by one name in every list", () => {
    const pc = buildPC(inv(), null, null);
    expect(pc.drives!.find((d) => d.optane)!.model).toBe("Intel Optane Memory M10 16 GB");
    expect(pc.parts!.ssd.specs.find(([, v]) => /Optane/.test(v))![1]).toBe("Intel Optane Memory M10, 13 GB NVMe SSD");
    expect(JSON.stringify([pc.parts, pc.drives, pc.board])).not.toMatch(/MEMPEK/);
  });

  it("never gives another drive's temperature as its own", () => {
    expect(buildPC(inv(), snap(0, [mx, optane]), null).parts!.ssd.temp).toBeUndefined();
    // Its sensors under another name, on its own disk number, are its own.
    expect(buildPC(inv(), snap(0, [mx, { ...seagate, hwName: "Seagate BarraCuda 510" }]), null).parts!.ssd.temp).toBe(41);
  });

  it("leads Storage in a day of the log, whatever order the log kept the drives in", () => {
    const pc = buildPC(inv(), snap(0), null);
    const day = recorded({ sensors: [mx, optane, seagate], samples: [{ t: 1, all: [33, 47, 41] }, { t: 2, all: [34, 48, 42] }] } as never, undefined, "tower", mainDriveSensor(pc));
    const storage = day.parts.find((p) => p.id === "ssd")!;
    expect(day.sensors[storage.lead].hwName).toBe(SEAGATE);
    expect(day.points[0].v[storage.lead]).toBe(41);
  });
});

describe("its recorded history", () => {
  const MIN = 60_000, start = Date.parse("2026-12-22T14:00:00Z");
  const old = (drive: number): HistoryPoint[] => Array.from({ length: 200 }, (_, i) => ({ t: start - (200 - i) * 10 * MIN, cpu: 50, gpu: 45, busy: i % 3 === 0, game: null, cpuLoad: 10, gpuLoad: 5, mem: 40, drive, board: 35 }));

  async function rig(store: MemoryStore, using: () => Inventory) {
    const c = { t: start, game: null as string | null };
    const link = {
      hello: async () => ({ version: "t", elevated: true }), inventory: async () => structuredClone(using()), facts: async () => structuredClone(fixtures.atlas.facts), snapshot: async () => snap(c.t, undefined, c.game),
    } as unknown as HelperLink;
    const client = new LocalClient(link, store, null, { tickMs: 1e9, syncEveryMs: 1e9, now: () => c.t });
    await client.start();
    const run = async (min: number) => { for (let i = 0; i < min; i++) { c.t += MIN; await client.tick(); } };
    const row = async () => { const pc = client.view(); return partByPart(pc, ownHistory(await client.history(pc.id, "7d"), pc.parts!.ssd.recordedFrom), c.t).rows.find((r) => r.id === "ssd")!; };
    return { client, run, row, c };
  }

  it("leaves out what older Rig recorded from the Optane module, so nothing is compared with another drive", async () => {
    const store = new MemoryStore();
    for (const p of old(36)) await store.addHistory(p);
    const { client, run, row, c } = await rig(store, inv);
    // 41° on the Windows drive isn't "warmer than usual" because an idle module sat at 36°.
    expect(await row()).toMatchObject({ now: 41, usual: null, state: "calm", high: { value: 41 } });
    // The other parts keep their whole week.
    const cpu = partByPart(client.view(), ownHistory(await client.history(client.view().id, "7d"), client.view().parts!.ssd.recordedFrom), c.t).rows.find((r) => r.id === "cpu")!;
    expect(cpu.usual).toEqual({ lo: 50, hi: 50 });
    // It learns the right drive's usual from there, from an hour of play, and still knows where to start after a restart.
    c.game = "Elden Ring";
    await run(90);
    expect(await row()).toMatchObject({ usual: { lo: 41, hi: 41 }, state: "calm" });
    client.stop();
    const again = await rig(store, inv);
    expect(again.client.view().parts!.ssd.recordedFrom).toBe(start);
    again.client.stop();
  });

  it("keeps every point where the drive is the one Rig always followed", async () => {
    const store = new MemoryStore();
    for (const p of old(40)) await store.addHistory(p);
    const { client, row } = await rig(store, () => inv({ disks: [disks[0], disks[2]] }));
    expect(client.view().parts!.ssd.recordedFrom).toBeUndefined();
    expect(await row()).toMatchObject({ usual: { lo: 40, hi: 40 } });
    client.stop();
  });

  it("starts again when Windows moves to a new drive, and not when a read misses which drive C: is on", async () => {
    const store = new MemoryStore();
    let now = inv({ disks: [disks[0], disks[2]] });
    const { client, run } = await rig(store, () => now);
    now = inv({ disks: [disks[0], disks[2]], volumes: [] });
    await run(30);
    expect(client.view().parts!.ssd.recordedFrom).toBeUndefined();
    now = inv({ disks: [disks[0], disks[2]], volumes: [{ letter: "C:", disk: 0, sizeGb: 465, freeGb: 200 }] });
    await run(30);
    expect(client.view().parts!.ssd).toMatchObject({ name: "Crucial MX500 500 GB" });
    expect(client.view().parts!.ssd.recordedFrom).toBeGreaterThan(start);
    client.stop();
  });
});
