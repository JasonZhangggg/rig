// About this Windows: its version, how it starts and what guards it, the page file, hardware errors and timers, as the
// tools PC builders use list them. A page of Windows settings, since that's where people look for Windows' own facts.
import { factOf, unitsOf } from "@rig/core";
import { Doors, PartSheet, SheetCard, Stack, Stacks, useFact, type SheetProps } from "../../components/sheet";
import { useAppSelector } from "../../state";

/** Its place among Windows settings' own pages ("#windows/about"). */
export const ABOUT = "about";
export const ABOUT_TITLE = "About this Windows";

/** "Windows 11 Pro 25H2", for the tile that opens it. Null where the helper hasn't said. */
export function useWindowsName(): string | null {
  return useAppSelector((c) => {
    const u = unitsOf(c.pc.units, "windows")[0];
    const [edition, version] = ["windows.edition", "windows.version"].map((f) => factOf(u, f));
    return typeof edition === "string" ? [edition, version].filter((x) => typeof x === "string").join(" ") : null;
  }, Object.is);
}

export function WindowsSheet(props: SheetProps) {
  return <PartSheet {...props}><Cards /></PartSheet>;
}

function Cards() {
  const errors = useFact("windows.whea").text;
  return (
    <>
      <Stacks>
        <Stack>
          <SheetCard title="Version" of={["version"]} />
          <SheetCard title="Hardware errors" of={["errors"]} words={{ "windows.whea": { name: "WHEA", look: !!errors && /^\d/.test(errors) } }} />
        </Stack>
        <Stack><SheetCard title="Start and protection" of={["start"]} words={{ "windows.vbs": { name: "VBS" }, "windows.hvci": { name: "Memory integrity (HVCI)" } }} /></Stack>
        <Stack>
          <SheetCard title="Page file" of={["memory"]} />
          <SheetCard title="Graphics and runtimes" of={["graphics"]} />
        </Stack>
      </Stacks>
      <Doors title="More" />
    </>
  );
}
