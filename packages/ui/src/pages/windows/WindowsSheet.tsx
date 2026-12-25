// About this Windows: its version, how it starts and what guards it, the page file, hardware errors and timers, as the
// tools PC builders use list them. A page of Windows settings, since that's where people look for Windows' own facts.
import { factOf, unitsOf, type UnitFacts, type ReadingId } from "@rig/core";
import { Doors, PartSheet, SheetCard, useFact, type SheetProps } from "../../components/sheet";
import { useApp, useAppSelector } from "../../state";
import type { HeadLine } from "../PartPage";
import { WindowsPlate, guardsOf } from "./WindowsPlate";

/** Its place among Windows settings' own pages ("#windows/about"). */
export const ABOUT = "about";
export const ABOUT_TITLE = "About this Windows";

/** "Windows 11 Pro 25H2", for the tile that opens it. Null where the helper hasn't said. */
export function useWindowsName(): string | null {
  return useAppSelector((c) => {
    const u = unitsOf(c.pc.units, "windows")[0];
    const [edition, version] = (["windows.edition", "windows.version"] as const).map((f) => factOf(u, f));
    return typeof edition === "string" ? [edition, version].filter((x) => typeof x === "string").join(" ") : null;
  }, Object.is);
}

/** The line under its name: its hardware errors, then a guard that's off and that games or Windows itself ask for. */
export function useWindowsLine(unit: UnitFacts | undefined): HeadLine {
  const { ask } = useApp();
  if (!unit) return {};
  const text = (id: ReadingId) => { const v = factOf(unit, id); return typeof v === "string" ? v : undefined; };
  const errors = text("windows.whea"), n = /^\d+/.exec(errors ?? "")?.[0], off = guardsOf(text).filter((g) => g.state === "look").map((g) => (g.id === "windows.bootMode" ? "Legacy boot is on" : `${g.name} is off`));
  if (n) return { todo: { text: `${n} hardware ${n === "1" ? "error" : "errors"} in 30 days`, act: "Ask what caused them", onAct: () => ask(`Windows logged ${n} hardware errors (WHEA) in the last 30 days. What caused them, and what should I do?`, { fresh: true }) } };
  if (off.length) return { todo: { text: off[0], act: "Ask what to do", onAct: () => ask(`${off.join(". ")}. Should I change that on this PC, and how?`, { fresh: true }) } };
  return { say: errors ? "No hardware errors in 30 days" : null };
}

export function WindowsSheet(props: SheetProps) {
  return (
    <PartSheet {...props}>
      <div className="lp">
        <WindowsPlate />
        <div className="lv-cols">
          <SheetCard title="More protection" of={["windows.iommu", "windows.credentialGuard", "windows.stackProtection"]} words={{ "windows.iommu": { name: "IOMMU" } }} />
          <SheetCard title="Graphics and runtimes" of={["graphics"]} />
          <div className="lp-stack"><SheetCard title="Page file" of={["memory"]} /><Errors /></div>
        </div>
        <Doors />
      </div>
    </PartSheet>
  );
}

function Errors() {
  const errors = useFact("windows.whea").text;
  return <SheetCard title="Hardware errors" of={["errors"]} words={{ "windows.whea": { name: "WHEA", look: !!errors && /^\d/.test(errors) } }} />;
}
