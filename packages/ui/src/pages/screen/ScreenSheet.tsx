// A screen's page: what it runs at now beside the best it can do, what fits down its cable, every other fact in short rows,
// and at the end tests to run on the screen itself.
import { cableTry, runsSlow, type SheetRow } from "@rig/core";
import { useMemo } from "react";
import { Amount, Doors, Figures, PartSheet, SheetCard, Stack, useSheet, type RowWords, type SheetProps } from "../../components/sheet";
import type { DeviceHead, Says } from "../devices/DevicePage";
import { CableTable } from "./CableTable";
import { ScreenTests } from "./ScreenTests";

const num = (t?: string) => (t ? parseFloat(t.replace(/,/g, "")) : NaN);

export function screenHead(says: Says): DeviceHead {
  const res = says("display.resolution"), made = says("display.native"), hz = num(says("display.refresh")), most = num(says("display.refreshMax"));
  const small = !!res && !!made && num(res) < num(made);
  return {
    verdict: runsSlow(hz, most) ? `${hz} Hz, it can do ${most}` : small ? `${res}, it's made for ${made}` : hz && most ? "At its best refresh rate" : null,
    look: runsSlow(hz, most) || small,
  };
}

const count = (r: SheetRow | undefined, words: (n: number) => string) => { const v = r?.value; const n = v && typeof v === "object" && "rows" in v ? v.rows.length : 0; return n ? words(n) : undefined; };

export function ScreenSheet(props: SheetProps) {
  return <PartSheet {...props} readings={[]}><Body /></PartSheet>;
}

type Rows = ReturnType<typeof useSheet>["rows"];
/** Whether it follows a game's rate now. A plain "Off" from a screen that doesn't offer it isn't a setting left off, so its row says that instead. */
const vrrNow = (rows: Rows) => { const now = rows.get("display.vrr")?.text; return now === "Off" && rows.get("display.adaptive")?.why === "unsupported" ? undefined : now; };

/** Is it set up right: each thing now, beside the best it can do. */
function Now() {
  const { rows } = useSheet(), at = (id: string) => rows.get(`display.${id}`);
  const res = at("resolution")?.text, made = at("native")?.text, rate = at("refresh")?.text, hz = num(rate), most = num(at("refreshMax")?.text), hdr = at("hdr")?.text, hasHdr = hdr === "On" || hdr === "Off", vrr = vrrNow(rows), range = at("adaptive")?.text;
  const small = num(res) < num(made);
  return (
    <Figures label="Screen now" figures={[
      !!rate && { name: "Refresh rate", value: <Amount text={rate} />, of: most ? `of ${at("refreshMax")!.text} at most` : undefined, look: runsSlow(hz, most), fact: "display.refresh display.refreshMax" },
      !!res && { name: "Resolution", value: res, of: small && `of ${made}`, look: small, fact: "display.resolution" },
      !!hdr && { name: "HDR", value: hasHdr ? hdr : "None", of: hasHdr && at("hdrKinds")?.text?.split(",")[0], fact: "display.hdr" },
      !!at("bits")?.text && { name: "Color", value: at("bits")!.text, of: at("format")?.text, fact: "display.bits display.format" },
      !!(vrr ?? range ?? at("adaptive")?.why === "unsupported") && { name: "Variable refresh", value: vrr?.split(",")[0] ?? (range ? "Yes" : "None"), of: range?.replace(/^Yes, /, ""), ...(vrr ? { fact: "display.vrr" } : {}) },
    ]} />
  );
}

const SHOWN = ["resolution", "refresh", "refreshMax", "bits", "format", "hdr"].map((f) => `display.${f}`);
const NAMES: RowWords = { "display.vrr": { name: "Variable refresh now" } };

function Body() {
  const { rows, unit } = useSheet(), laptop = /^Built in/.test(rows.get("display.connector")?.text ?? "");
  const piped = useMemo(() => !!cableTry(unit), [unit]);
  const modes = count(rows.get("display.modes"), (n) => `${n} ${n === 1 ? "resolution" : "resolutions"}`), own = count(rows.get("display.timings"), (n) => `${n} ${n === 1 ? "mode" : "modes"}`), raw = count(rows.get("display.raw"), (n) => `${n * 16} bytes`);
  const drawn = [...SHOWN, ...(/^\w+$/.test(vrrNow(rows) ?? "") ? ["display.vrr"] : []), ...(piped ? ["display.carries", "display.needs"] : [])];
  return (
    <div className="scr">
      <Now />
      <CableTable unit={unit} laptop={laptop} />
      <div className="drv-facts">
        <Stack>
          <SheetCard title="Panel" of={["panel"]} />
          <SheetCard title="Picture" of={["picture"]} drawn={drawn} words={NAMES} />
        </Stack>
        <Stack>
          <SheetCard title="Color" of={["color"]} />
          <SheetCard title="HDR and brightness" of={["hdr"]} />
        </Stack>
        <Stack>
          <SheetCard title={laptop ? "Link" : "Plug and link"} of={["cable"]} drawn={drawn} />
          <SheetCard title="Refresh rate" of={["motion"]} />
          <SheetCard title="In Windows" of={["windows"]} />
        </Stack>
      </div>
      <Doors says={{ ...(modes ? { modes } : {}), ...(own ? { own } : {}), ...(raw ? { raw } : {}) }} />
      <ScreenTests unit={unit} />
    </div>
  );
}
