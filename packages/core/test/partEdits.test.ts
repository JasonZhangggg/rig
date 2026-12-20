// The person's own names for their parts and the parts they add: they win over what Rig reads, everywhere the PC is
// shown, and taking one back shows what Rig read again.
import { describe, expect, it } from "vitest";
import { LocalClient, MemoryStore, boardCode, buildPC, manualTargets, withPartEdits, type Inventory, type PC } from "../src";
import { DemoClient, SimulatedLink, fixtures } from "../src/demo";

DemoClient.pace = 0;

const atlas = () => buildPC(fixtures.atlas.inv, null, fixtures.atlas.facts);
const named = (pc: PC) => Object.fromEntries(Object.entries(pc.parts ?? {}).map(([k, p]) => [k, p.name]));

describe("the person's names for parts", () => {
  it("shows their name for a part, keeps what Rig read, and shows Rig's again once they take theirs back", () => {
    const read = atlas();
    const pc = buildPC(fixtures.atlas.inv, null, fixtures.atlas.facts, { edits: { gpu: { name: "MSI RTX 4070 SUPER Ventus 2X" } } });
    expect(pc.parts!.gpu).toMatchObject({ name: "MSI RTX 4070 SUPER Ventus 2X", maker: "MSI", model: "RTX 4070 SUPER Ventus 2X", detected: { name: read.parts!.gpu.name } });
    // Applied again, as the website does to a view the PC already applied them to, nothing stacks.
    expect(withPartEdits(pc)).toEqual(pc);
    // Taken back, as on the website, where the newer names come with the account and the view is the PC's last upload.
    const back = withPartEdits({ ...pc, edits: {} });
    expect(named(back)).toEqual(named(read));
    expect(back.parts!.gpu.detected).toBeUndefined();
  });

  it("reads a maker whose name takes more than one word, so its manual is looked up on the right site", () => {
    const pc = buildPC(fixtures.atlas.inv, null, fixtures.atlas.facts, { edits: { case: { name: "Fractal Design North" }, psu: { name: "be quiet! Pure Power 12 M 750W" } } });
    expect(pc.parts!.case).toMatchObject({ name: "Fractal Design North", maker: "Fractal Design", model: "North" });
    expect(pc.parts!.psu).toMatchObject({ maker: "be quiet!", model: "Pure Power 12 M 750W" });
  });

  it("keeps the maker Rig read when the new name leaves it off", () => {
    const pc = buildPC(fixtures.atlas.inv, null, fixtures.atlas.facts, { edits: { motherboard: { name: "MAG B650 TOMAHAWK WIFI (rev 1.1)" } } });
    expect(pc.parts!.motherboard).toMatchObject({ name: "MAG B650 TOMAHAWK WIFI (rev 1.1)", maker: "MSI", model: "MAG B650 TOMAHAWK WIFI (rev 1.1)" });
  });

  it("names a drive Windows only knows by a raw id, on the storage map and in Storage when Windows runs from it", () => {
    const read = atlas();
    const raw = read.drives!.find((d) => !d.system && d.model !== "Other drives")!;
    const sys = read.drives!.find((d) => d.system)!;
    const pc = buildPC(fixtures.atlas.inv, null, fixtures.atlas.facts, { edits: { [`drive:${raw.model}`]: { name: "Seagate BarraCuda 4TB" }, [`drive:${sys.model}`]: { name: "Samsung 990 PRO" } } });
    expect(pc.drives!.map((d) => d.model)).toContain("Seagate BarraCuda 4TB");
    expect(pc.parts!.ssd.name).toBe("Samsung 990 PRO");
    const back = withPartEdits({ ...pc, edits: {} });
    expect(back.drives!.map((d) => d.model)).toEqual(read.drives!.map((d) => d.model));
    expect(back.parts!.ssd.name).toBe(read.parts!.ssd.name);
  });

  it("adds the parts Rig can't see after the ones it read, and drops them once they're removed", () => {
    const pc = buildPC(fixtures.atlas.inv, null, fixtures.atlas.facts, {
      edits: { cooler: { name: "Noctua NH-D15" }, case: { name: "Fractal Design North" }, "added:fans-arctic-p12": { name: "Arctic P12 PWM", kind: "fans" } },
    });
    expect(pc.parts!.cooler).toMatchObject({ name: "Noctua NH-D15", type: "CPU cooler", maker: "Noctua", model: "NH-D15", added: true });
    expect(pc.parts!.case).toMatchObject({ name: "Fractal Design North", detected: { name: "Your case" } });
    expect(pc.parts!["added:fans-arctic-p12"]).toMatchObject({ name: "Arctic P12 PWM", type: "Case fans" });
    expect(Object.keys(withPartEdits({ ...pc, edits: {} }).parts!)).toEqual(Object.keys(atlas().parts!));
  });

  it("looks a renamed or added part's manual up by the maker and model the person gave", () => {
    const pc = buildPC(fixtures.atlas.inv, null, fixtures.atlas.facts, {
      edits: { gpu: { name: "MSI RTX 4070 SUPER Ventus 2X" }, cooler: { name: "Noctua NH-D15" }, "added:psu-corsair-rm850x": { name: "Corsair RM850x", kind: "psu" } },
    });
    const t = manualTargets(pc);
    // The person named the card, so there's nothing left to ask.
    expect(t.find((x) => x.part === "gpu")).toEqual({ part: "gpu", kind: "gpu", maker: "MSI", model: "RTX 4070 SUPER Ventus 2X", source: "detected" });
    expect(t.find((x) => x.part === "cooler")).toMatchObject({ kind: "cooler", maker: "Noctua", model: "NH-D15" });
    expect(t.find((x) => x.part === "added:psu-corsair-rm850x")).toMatchObject({ kind: "psu", maker: "Corsair", model: "RM850x" });
  });

  it("keeps the names on the PC itself, so they're there after a restart and go up with the PC to the account", async () => {
    const store = new MemoryStore();
    const client = new LocalClient(new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts), store, null, {});
    const [pc] = await client.machines();
    await client.rename(pc.id, { edits: { gpu: { name: "MSI RTX 4070 SUPER Ventus 2X" } } });
    const again = new LocalClient(new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts), store, null, {});
    const [after] = await again.machines();
    expect(after.parts!.gpu.name).toBe("MSI RTX 4070 SUPER Ventus 2X");
    expect(after.edits).toEqual({ gpu: { name: "MSI RTX 4070 SUPER Ventus 2X" } });
  });
});

describe("an MSI board's manual", () => {
  it("is looked up by the name on the box, with MSI's code for the board beside it", () => {
    expect(boardCode("Z370-A PRO (MS-7B48)")).toEqual({ model: "Z370-A PRO", code: "MS-7B48" });
    expect(boardCode("MS-7B48")).toEqual({ model: "MS-7B48", code: "MS-7B48" });
    expect(boardCode("ROG STRIX B650-A GAMING WIFI")).toEqual({ model: "ROG STRIX B650-A GAMING WIFI" });

    const inv: Inventory = { ...fixtures.atlas.inv, board: { ...fixtures.atlas.inv.board, manufacturer: "Micro-Star International Co., Ltd.", product: "Z370-A PRO (MS-7B48)" } };
    expect(manualTargets(buildPC(inv, null, fixtures.atlas.facts))[0]).toEqual({ part: "motherboard", kind: "motherboard", maker: "MSI", model: "Z370-A PRO", code: "MS-7B48", source: "detected" });
  });
});
