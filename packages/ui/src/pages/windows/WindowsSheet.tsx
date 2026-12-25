// About this Windows: its version, how long it has run and what guards it, then the page file, hardware errors and timers,
// as the tools PC builders use list them. A page of Windows settings, since that's where people look for Windows' own facts.
import { factOf, unitsOf, type UnitFacts, type ReadingId } from "@rig/core";
import { Doors, Figures, PartSheet, SheetCard, Stack, useFact, useSheet, type SheetProps } from "../../components/sheet";
import { dateText } from "../../dateText";
import { useApp, useAppSelector } from "../../state";
import type { HeadLine } from "../PartPage";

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

/** What games and Windows Security ask for, where it's off. */
const offIn = (text: (id: ReadingId) => string | undefined) => ([["windows.bootMode", /UEFI/, "Legacy boot is on"], ["windows.secureBoot", /^On/, "Secure Boot is off"], ["windows.hvci", /^On/, "Memory integrity is off"]] as const)
  .flatMap(([id, on, say]) => { const v = text(id); return v === undefined || on.test(v) ? [] : [{ id, say }]; });

/** The line under its name: its hardware errors, then a guard that's off and that games or Windows itself ask for. */
export function useWindowsLine(unit: UnitFacts | undefined): HeadLine {
  const { ask } = useApp();
  if (!unit) return {};
  const text = (id: ReadingId) => { const v = factOf(unit, id); return typeof v === "string" ? v : undefined; };
  const errors = text("windows.whea"), n = /^\d+/.exec(errors ?? "")?.[0], off = offIn(text).map((g) => g.say);
  if (n) return { todo: { text: `${n} hardware ${n === "1" ? "error" : "errors"} in 30 days`, act: "Ask what caused them", onAct: () => ask(`Windows logged ${n} hardware errors (WHEA) in the last 30 days. What caused them, and what should I do?`, { fresh: true }) } };
  if (off.length) return { todo: { text: off[0], act: "Ask what to do", onAct: () => ask(`${off.join(". ")}. Should I change that on this PC, and how?`, { fresh: true }) } };
  return { say: errors ? "No hardware errors in 30 days" : null };
}

function Now() {
  const { rows } = useSheet(), text = (id: string) => rows.get(id)?.text, off = offIn(text).map((g) => g.id), tpm = useAppSelector((c) => factOf(unitsOf(c.pc.units, "motherboard")[0], "motherboard.tpm"), Object.is);
  const [version, build, uptime, boot, hvci] = (["version", "build", "uptime", "secureBoot", "hvci"] as const).map((f) => text(`windows.${f}`));
  const ran = /^(\S+) (\S+) \((.+)\)$/.exec(uptime ?? ""), since = ran && Date.parse(`${ran[1]}T${ran[2]}`);
  return (
    <Figures label="This Windows" figures={[
      !!version && { name: "Version", value: version, of: build && `Build ${build}`, fact: "windows.version windows.build" },
      !!uptime && { name: "Running for", value: ran ? ran[3].replace(/^(\d+ days? \d+ h) \d+ min$/, "$1") : uptime, of: !!since && `since ${dateText(since, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`, fact: "windows.uptime" },
      !!boot && { name: "Secure Boot", value: boot, look: off.includes("windows.secureBoot"), fact: "windows.secureBoot" },
      typeof tpm === "string" && { name: "TPM", value: /^Version /.test(tpm) ? tpm.replace("Version ", "") : "None", look: !/^Version 2/.test(tpm) },
      !!hvci && { name: "Memory integrity", value: hvci, look: off.includes("windows.hvci"), fact: "windows.hvci" },
    ]} />
  );
}

export function WindowsSheet(props: SheetProps) {
  return (
    <PartSheet {...props}>
      <div className="lp">
        <Now />
        <div className="drv-facts">
          <Stack><Guards /><Errors /></Stack>
          <Stack><SheetCard title="Windows" of={["version"]} drawn={["windows.version", "windows.build", "windows.uptime"]} /><SheetCard title="Page file" of={["memory"]} /></Stack>
          <Stack><SheetCard title="Graphics and runtimes" of={["graphics"]} /></Stack>
        </div>
        <Doors />
      </div>
    </PartSheet>
  );
}

function Guards() {
  const boot = useFact("windows.bootMode").text;
  return <SheetCard title="Security" of={["start"]} drawn={["windows.secureBoot", "windows.hvci"]} words={{ "windows.bootMode": { look: !!boot && !/UEFI/.test(boot) }, "windows.vbs": { name: "Core isolation (VBS)" }, "windows.iommu": { name: "IOMMU" } }} />;
}

function Errors() {
  const errors = useFact("windows.whea").text;
  return <SheetCard title="Hardware errors" of={["errors"]} words={{ "windows.whea": { name: "WHEA", look: !!errors && /^\d/.test(errors) } }} />;
}
