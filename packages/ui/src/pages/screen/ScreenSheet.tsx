// A screen's page: the five things someone checks after plugging it in, then the screen itself with tests to run on it, the
// cable with room to try another picture, and every other fact in short rows.
import { cableTry, runsSlow, type SheetRow } from "@rig/core";
import { useMemo } from "react";
import { Doors, PartSheet, SheetCard, Stack, useSheet, type RowWords, type SheetProps } from "../../components/sheet";
import type { DeviceHead, Says } from "../devices/DevicePage";
import { CablePipe } from "./CablePipe";
import { ScreenFace } from "./ScreenFace";

const num = (t?: string) => (t ? parseFloat(t.replace(/,/g, "")) : NaN);

export function screenHead(says: Says): DeviceHead {
  const res = says("display.resolution"), made = says("display.native"), hz = num(says("display.refresh")), most = num(says("display.refreshMax"));
  const small = !!res && !!made && num(res) < num(made);
  return {
    verdict: runsSlow(hz, most) ? `${hz} Hz, it can do ${most}` : small ? `${res}, it's made for ${made}` : hz && most ? "At its best refresh rate" : null,
    look: runsSlow(hz, most) || small,
    // The page's own five facts say them.
    figures: [],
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
function AtAGlance() {
  const { rows } = useSheet(), at = (id: string) => rows.get(`display.${id}`);
  const res = at("resolution")?.text, made = at("native")?.text, hz = num(at("refresh")?.text), most = num(at("refreshMax")?.text), hdr = at("hdr")?.text, vrr = vrrNow(rows), range = at("adaptive")?.text;
  const small = num(res) < num(made), late = runsSlow(hz, most), follows = range?.replace(/^Yes, /, "").replace(/ Hz$/, "");
  const facts: { name: string; value?: string; of?: string; look?: boolean; ids: string }[] = [
    { name: "Resolution", value: res, ...(small ? { of: `of ${made}` } : {}), look: small, ids: "display.resolution" },
    { name: "Refresh", value: at("refresh")?.text, ...(most ? { of: `of ${at("refreshMax")!.text!.replace(/ Hz$/, "")}` } : {}), look: late, ids: "display.refresh display.refreshMax" },
    { name: "Color", value: at("bits")?.text, of: at("format")?.text, ids: "display.bits display.format" },
    { name: "HDR", value: hdr === "On" || hdr === "Off" ? hdr : hdr ? "None" : undefined, of: hdr === "On" || hdr === "Off" ? at("hdrKinds")?.text?.split(",")[0] : undefined, ids: "display.hdr" },
    { name: "Variable refresh", value: vrr?.split(",")[0] ?? (range ? "Yes" : at("adaptive")?.why === "unsupported" ? "Not offered" : undefined), of: follows, ids: vrr ? "display.vrr" : "" },
  ];
  return <dl className="glance">{facts.filter((f) => f.value).map((f) => <div key={f.name} data-fact={f.ids || undefined} className={f.look ? "is-look" : undefined}><dt>{f.name}</dt><dd><b>{f.value}</b>{f.of && <> <small>{f.of}</small></>}</dd></div>)}</dl>;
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
      <AtAGlance />
      <ScreenFace unit={unit} laptop={laptop} />
      <CablePipe unit={unit} laptop={laptop} />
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
          <SheetCard title={laptop ? "Link" : "Cable"} of={["cable"]} drawn={drawn} />
          <SheetCard title="Refresh rate" of={["motion"]} />
          <SheetCard title="In Windows" of={["windows"]} />
        </Stack>
      </div>
      <Doors says={{ ...(modes ? { modes } : {}), ...(own ? { own } : {}), ...(raw ? { raw } : {}) }} />
    </div>
  );
}
