import { describe, expect, it } from "vitest";
import { buildPC, gpuChip, hardwareFacts, manualTargets, resolveBuild, type Inventory } from "../src";
import { fixtures } from "../src/demo";
import { boardsMatrix, cpusMatrix, gpusMatrix, integratedMatrix } from "./fixtures/partsMatrix";

// Rig's views and manual lookups across many real parts, named the way Windows names them, not just the demo PCs'.
const atlas = (): Inventory => structuredClone(fixtures.atlas.inv);
const withBoard = (manufacturer: string, product: string) => { const inv = atlas(); inv.board = { ...inv.board, manufacturer, product }; return inv; };
const withGpus = (gpus: Partial<Inventory["gpus"][number]>[]) => { const inv = atlas(); inv.gpus = gpus.map((g) => ({ ...atlas().gpus[0], ...g })) as Inventory["gpus"]; return inv; };

describe("boards Windows names", () => {
  it.each(boardsMatrix)("draws $product at its real size", ({ manufacturer, product, form }) => {
    expect(resolveBuild({ board: { manufacturer, product } }).board.form).toBe(form);
  });

  it("knows MSI's Tomahawk by the name Windows gives it, with MSI's MS-7D75 code on the end", () => {
    const product = "MAG B650 TOMAHAWK WIFI (MS-7D75)";
    const board = resolveBuild({ board: { manufacturer: "Micro-Star International Co., Ltd.", product } }).board;
    expect(board.source).toBe("detected");
    expect(board.layoutFrom).toBe(resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board.layoutFrom);
    expect(hardwareFacts(withBoard("Micro-Star International Co., Ltd.", product)).board.m2Slots).toBe(3);
  });

  // By the name on the box: MSI's code for the board ("MS-7D75") goes beside it, for the search, not in the model.
  it.each(boardsMatrix)("looks up $product's own manual", ({ manufacturer, product }) => {
    const t = manualTargets(buildPC(withBoard(manufacturer, product), null, null)).find((x) => x.kind === "motherboard");
    const code = /\((MS-[0-9A-Z]+)\)$/.exec(product)?.[1];
    expect(t).toMatchObject({ model: product.replace(/\s*\(MS-[0-9A-Z]+\)$/, ""), ...(code ? { code } : {}) });
    expect(t!.maker).not.toBe("");
  });
});

describe("graphics cards Windows names", () => {
  it.each(gpusMatrix)("knows the chip of $name", ({ name }) => {
    expect(gpuChip(name)).toMatch(/^(RTX|GTX|RX|Arc) [A-Z]?\d{3,4}( (Ti SUPER|Ti|SUPER|XTX|XT|GRE))?$/);
  });

  it("names Intel's Arc cards without Windows' trademark signs", () => {
    expect(gpuChip("Intel(R) Arc(TM) B580 Graphics")).toBe("Arc B580");
    const t = manualTargets(buildPC(withGpus([{ name: "Intel(R) Arc(TM) B580 Graphics", vendor: "intel", integrated: false }]), null, null)).find((x) => x.kind === "gpu");
    expect(t).toMatchObject({ maker: "Intel", model: "Arc B580 Graphics" });
  });

  it.each(gpusMatrix)("asks for $name's card manual", ({ name, vendor, subsysVendor }) => {
    const pc = buildPC(withGpus([{ name, vendor, subsysVendor, integrated: false }]), null, null);
    expect(manualTargets(pc).find((x) => x.kind === "gpu")).toMatchObject({ askModel: true });
  });

  it.each(integratedMatrix)("looks up no card manual for a desktop with only $name", ({ name, vendor, cpu }) => {
    const inv = withGpus([{ name, vendor, integrated: true, subsysVendor: undefined, vramMb: undefined }]);
    inv.cpu = { ...inv.cpu, name: cpu };
    expect(manualTargets(buildPC(inv, null, null)).find((x) => x.kind === "gpu")).toBeUndefined();
  });
});

describe("processors Windows names", () => {
  it.each(cpusMatrix)("fits $name to $socket", ({ name, socket }) => {
    const inv = atlas();
    inv.cpu = { ...inv.cpu, name };
    inv.board = { ...inv.board, product: "" };
    expect(hardwareFacts(inv).cpu.socket).toBe(socket);
  });
});
