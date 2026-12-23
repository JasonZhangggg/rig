// A new reading every two seconds draws again only what shows it: screens that show names, chat or buttons stay as they are.
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isBackground, type PC } from "@rig/core";
import { DemoClient } from "@rig/core/demo";

const { useUpgrades } = await import("../src/pages/upgrades/PCUpgrades");
const { AppProvider, keepUnchanged, useActions, useApp, useData, useStillPC } = await import("../src/state");

const draws: Record<string, number> = {};
const drew = (k: string) => { draws[k] = (draws[k] ?? 0) + 1; };

function Buttons() { useActions(); drew("buttons"); return null; }
function Name() { const pc = useStillPC(); drew("name"); return <p>{pc.name}: {pc.issues?.length ?? 0} issues</p>; }
function Chat() { const { chat } = useData("chat"); drew("chat"); return <p>{chat.length} messages</p>; }
const upgrades = new Set<unknown>();
/** Like the PC page: drawn on every reading, and works out the upgrade ideas each time. */
function Upgrades() { useApp(); upgrades.add(useUpgrades()); return null; }
function Live() { const { pc } = useApp(); drew("live"); return <p>CPU {pc.parts?.cpu?.temp}</p>; }

/** Renders the four screens on a demo PC and hands back a way to send it a new reading. */
async function setup() {
  const client = new DemoClient();
  let send!: (pc: PC) => void;
  let last!: PC;
  const real = client.watch.bind(client);
  vi.spyOn(client, "watch").mockImplementation((id, cb) => {
    send = cb;
    return real(id, (pc) => { if (!last) cb(pc); last = pc; });
  });
  // The demo makes Atlas's background log after the first reading, at its own pace, and the recordings it adds are not a
  // new reading. Count draws only once it's there.
  let logged!: () => void;
  const backgroundLog = new Promise<void>((r) => { logged = r; });
  const realRecordings = client.watchRecordings.bind(client);
  vi.spyOn(client, "watchRecordings").mockImplementation((id, cb) => realRecordings(id, (list) => {
    cb(list);
    if (list.some((r) => isBackground(r.id))) logged();
  }));
  render(<AppProvider client={client} fallback={(s) => <p>{s}</p>}><Buttons /><Name /><Chat /><Live /><Upgrades /></AppProvider>);
  await screen.findByText(/^CPU/);
  await act(() => backgroundLog);
  const reading = (change: (pc: PC) => PC) => act(async () => { last = change(structuredClone(last)); send(last); });
  return { reading };
}

/** A new reading: the processor a degree warmer and a little more memory in use, seen a second later. */
const warmer = (pc: PC): PC => {
  const ram = pc.parts!.ram;
  return {
    ...pc,
    seenAt: new Date(Date.parse(pc.seenAt ?? "2026-01-01") + 1000).toISOString(),
    parts: {
      ...pc.parts,
      cpu: { ...pc.parts!.cpu, temp: (pc.parts!.cpu.temp ?? 50) + 1 },
      ram: { ...ram, specs: [...ram.specs.filter(([k]) => k !== "In use"), ["In use", `${Math.random().toFixed(3)} GB`]] },
    },
  };
};

beforeEach(() => { for (const k of Object.keys(draws)) delete draws[k]; localStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Drawing again on a new reading", () => {
  it("draws only the live reading again when temperatures change", async () => {
    const { reading } = await setup();
    const before = { ...draws };
    for (let i = 0; i < 3; i++) await reading(warmer);
    expect(draws.live - before.live).toBe(3);
    expect(draws.buttons).toBe(before.buttons);
    expect(draws.name).toBe(before.name);
    expect(draws.chat).toBe(before.chat);
  });

  it("hands the Upgrades tab the same ideas on a new reading", async () => {
    const { reading } = await setup();
    upgrades.clear();
    for (let i = 0; i < 3; i++) await reading(warmer);
    expect(upgrades.size).toBe(1);
  });

  it("draws the PC's name and issues again when an issue comes or goes", async () => {
    const { reading } = await setup();
    const before = { ...draws };
    await reading((pc) => ({ ...warmer(pc), issues: (pc.issues ?? []).slice(1) }));
    expect(draws.name).toBe(before.name + 1);
    expect(draws.buttons).toBe(before.buttons);
  });
});

describe("keepUnchanged", () => {
  it("keeps the parts that didn't change as the same objects", () => {
    const prev = { a: { b: [1, 2] }, c: { d: 1 }, e: [{ f: 1 }] };
    const next = keepUnchanged(prev, structuredClone({ ...prev, c: { d: 2 } }));
    expect(next.a).toBe(prev.a);
    expect(next.e).toBe(prev.e);
    expect(next.c).not.toBe(prev.c);
    expect(keepUnchanged(prev, structuredClone(prev))).toBe(prev);
  });

  // Windows settings are read into a Map. Two Maps have no keys of their own, so a changed one was taken for the old
  // one, and the page kept saying "Windows default" after a change it had just made.
  it("takes a new Map or Set for what it is", () => {
    const read = (v: string) => ({ at: 1, values: new Map([["HideFileExt", [v]]]) });
    expect(keepUnchanged(read("1"), read("0")).values.get("HideFileExt")).toEqual(["0"]);
    expect([...keepUnchanged(new Set([1]), new Set([2]))]).toEqual([2]);
  });
});
