// The demo with one part's facts swapped for a fixture's, opened on that part's page.
import { render, screen, waitFor } from "@testing-library/react";
import { expect } from "vitest";
import type { PC, Reading, SheetRow, UnitFacts } from "@rig/core";
import { sheetOf } from "@rig/core";
import { DemoClient } from "@rig/core/demo";

export class WithUnits extends DemoClient {
  constructor(private with_: UnitFacts[], private readings?: Reading[]) { super(); }
  override watch(id: string, cb: (pc: PC) => void) {
    const part = this.with_[0].part;
    return super.watch(id, (pc) => cb({ ...pc, units: [...(pc.units ?? []).filter((u) => u.part !== part), ...this.with_], ...(this.readings ? { readings: [...(pc.readings ?? []).filter((r) => r.part !== part), ...this.readings] } : {}) }));
  }
}

/** The demo while its helper still reads: no part has answered. */
export class StillReading extends DemoClient {
  override watch(id: string, cb: (pc: PC) => void) { return super.watch(id, ({ units: _none, ...pc }) => cb({ ...pc, unitsReading: true })); }
}

/** Every fact of these units that has a value and isn't behind a door, and isn't on the page: neither its words nor its mark (data-fact). */
export function notOnPage(units: UnitFacts[], page: HTMLElement): string[] {
  const marked = new Set([...page.querySelectorAll("[data-fact]")].flatMap((e) => e.getAttribute("data-fact")!.split(" ")).map((x) => x.replace(/@.*/, "")));
  const text = page.textContent!;
  const missing = (r: SheetRow) => !marked.has(r.id) && !(r.text !== undefined && text.includes(r.text));
  return units.flatMap((u) => sheetOf(u).groups.filter((g) => !g.deep).flatMap((g) => g.rows).filter(missing).map((r) => r.id));
}
/** The page's doors, and the deep groups that should have one: those with something in them. */
export const doorsOn = (page: HTMLElement) => [...page.querySelectorAll("[data-door]")].map((e) => e.getAttribute("data-door")!);
export const deepGroups = (u: UnitFacts) => sheetOf(u).groups.filter((g) => g.deep && g.rows.some((r) => r.value !== undefined)).map((g) => g.id);

export async function openPart(App: typeof import("../src/App").RigApp, id: string, client: DemoClient = new DemoClient()) {
  location.hash = `pc/${id}`;
  render(<App client={client} />);
  await screen.findByRole("tab", { name: "Specs", selected: true }, { timeout: 10000 });
  await waitFor(() => expect(document.querySelector(".ps-card")).toBeTruthy(), { timeout: 10000 });
  return document.querySelector<HTMLElement>("#main")!;
}
