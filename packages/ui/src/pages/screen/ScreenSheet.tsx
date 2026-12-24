// A screen's facts. First what someone checks after plugging one in: is it at its best resolution and refresh rate, how
// many bits, HDR, and whether the cable carries it. Then the panel, its colors, and everything its EDID says behind doors.
import type { SheetRow } from "@rig/core";
import { Doors, LineEnds, LinkBars, MiniTable, PartSheet, ScaleLine, SheetCard, Stack, Stacks, useFact, useSheet, type LinkBar, type MiniCell, type SheetProps } from "../../components/sheet";
import type { DeviceHead, Says } from "../devices/DevicePage";

const num = (t?: string) => (t ? parseFloat(t.replace(/,/g, "")) : NaN);
/** Under its fastest by more than Windows' rounding, on a screen that has a faster rate worth having. */
const slow = (now: number, most: number) => most >= 75 && most - now > 1;

export function screenHead(says: Says): DeviceHead {
  const res = says("display.resolution"), made = says("display.native"), hz = num(says("display.refresh")), most = num(says("display.refreshMax"));
  const hdr = says("display.hdr"), plug = says("display.connector"), bits = says("display.bits");
  const small = !!res && !!made && num(res) < num(made);
  return {
    verdict: slow(hz, most) ? `${hz} Hz, it can do ${most}` : small ? `${res}, it's made for ${made}` : hz && most ? "At its best refresh rate" : null,
    look: slow(hz, most) || small,
    figures: res && hz ? [
      { name: "Refresh rate", value: String(hz), unit: "Hz", look: slow(hz, most) }, { name: "Resolution", value: res },
      ...(plug ? [{ name: "Cable", value: plug }] : []), ...(bits ? [{ name: "Color depth", value: bits }] : []), ...(hdr === "On" || hdr === "Off" ? [{ name: "HDR", value: hdr }] : []),
    ] : [],
  };
}

const cell = (r: SheetRow | undefined, text = r?.text): MiniCell | null => (r?.text ? { text, fact: r.id } : null);

/** Now beside the best it can do: the four things that say whether the screen is set up right. */
function NowAndBest() {
  const { rows } = useSheet();
  const at = (id: string) => rows.get(`display.${id}`);
  const hdr = at("hdr"), can = at("hdrKinds")?.text;
  const small = num(at("resolution")?.text) < num(at("native")?.text), late = slow(num(at("refresh")?.text), num(at("refreshMax")?.text));
  const look = (c: MiniCell | null, on: boolean) => (c && on ? { ...c, look: true } : c);
  return (
    <MiniTable label="Now, and the best it can do" cols={[{ name: "", width: "30%" }, { name: "Now", now: true }, { name: "Best" }]} rows={[
      { key: "res", cells: ["Resolution", look(cell(at("resolution")), small), cell(at("native"))] },
      { key: "hz", cells: ["Refresh", look(cell(at("refresh")), late), cell(at("refreshMax"))] },
      { key: "bits", cells: ["Color depth", cell(at("bits")), at("panelBits")?.text ?? null] },
      { key: "hdr", cells: ["HDR", cell(hdr, hdr?.text === "On" || hdr?.text === "Off" ? hdr.text : "None"), can ? can.split(",")[0] : null] },
    ]} />
  );
}

/** The rate now on the way to the fastest, and where variable refresh starts and stops. */
function RefreshLine() {
  const now = num(useFact("display.refresh").text), most = num(useFact("display.refreshMax").text);
  if (!now || !most) return null;
  return (
    <>
      <ScaleLine now={now} max={most} look={slow(now, most)} text={`${now} Hz now, ${most} Hz at most`} />
      <LineEnds><span><b>{now} Hz</b> now</span><span><b>{most} Hz</b> at most</span></LineEnds>
    </>
  );
}

const GAMUTS = ["srgb", "p3", "adobe", "bt2020"];
/** How much of each color space its own primaries cover, each against all of it. */
function Coverage() {
  const { rows } = useSheet();
  const all = GAMUTS.map((g) => rows.get(`display.${g}`)).filter((r) => r?.text);
  if (!all.length) return null;
  return (
    <ul className="ps-link ps-cover" aria-label="How much of each color space it covers">
      {all.map((r) => (
        <li key={r!.id} data-fact={r!.id}>
          <span>{r!.label}</span><span className="ps-meter" aria-hidden="true"><i style={{ transform: `translateX(${num(r!.text) - 100}%)` }} /></span><b>{r!.text}</b>
        </li>
      ))}
    </ul>
  );
}

/** What the cable has room for, against what the picture takes at its fastest and now. */
function CableBars() {
  const { rows } = useSheet();
  const has = (id: string) => rows.get(`display.${id}`)?.text;
  const room = has("carries"), most = has("needsMax"), now = has("needs"), hz = num(has("refreshMax"));
  // With nothing to hold them against, what the picture needs is two rows.
  if (!room) return null;
  const bars: LinkBar[] = [
    { name: "Link", text: "carries", rate: num(room), says: room, fact: "display.carries" },
    ...(most ? [{ name: hz ? `${hz} Hz` : "Fastest", text: "needs", rate: num(most), says: most, fact: "display.needsMax" }] : []),
    ...(now ? [{ name: "Now", text: "needs", rate: num(now), says: now, now: true, fact: "display.needs" }] : []),
  ];
  return (
    <>
      <LinkBars bars={bars} label="What the cable carries and what the picture needs" />
      {most && hz > 0 && <p className="ps-note">{num(room) >= num(most) ? `There's room for ${hz} Hz on this cable.` : `${hz} Hz needs more than this link carries, so the card and screen squeeze the picture (DSC) or send less color.`}</p>}
    </>
  );
}

const count = (r: SheetRow | undefined, words: (n: number) => string) => { const v = r?.value; const n = v && typeof v === "object" && "rows" in v ? v.rows.length : 0; return n ? words(n) : undefined; };

export function ScreenSheet(props: SheetProps) {
  return <PartSheet {...props} readings={[]}><Cards /></PartSheet>;
}

function Cards() {
  const { rows } = useSheet();
  const modes = count(rows.get("display.modes"), (n) => `${n} ${n === 1 ? "resolution" : "resolutions"}`);
  const own = count(rows.get("display.timings"), (n) => `${n} ${n === 1 ? "mode" : "modes"}`);
  const raw = count(rows.get("display.raw"), (n) => `${n * 16} bytes`);
  return (
    <>
      <Stacks>
        <Stack>
          <SheetCard title="Picture" of={["picture"]} drawn={["resolution", "native", "refresh", "refreshMax", "bits", "hdr"].map((f) => `display.${f}`)}
            words={{ "display.vrr": { name: "Variable refresh" }, "display.format": { name: "Color format" } }}><NowAndBest /></SheetCard>
          <SheetCard title="Refresh rate" of={["motion"]}><RefreshLine /></SheetCard>
          <SheetCard title="In Windows" of={["windows"]} />
        </Stack>
        <Stack>
          <SheetCard title="Panel" of={["panel"]} />
          <SheetCard title="Color" of={["color"]} drawn={GAMUTS.map((g) => `display.${g}`)}><Coverage /></SheetCard>
        </Stack>
        <Stack>
          <SheetCard title={/^Built in/.test(rows.get("display.connector")?.text ?? "") ? "Link" : "Cable"} of={["cable"]} drawn={rows.get("display.carries")?.text ? ["display.carries", "display.needs", "display.needsMax"] : []}><CableBars /></SheetCard>
          <SheetCard title="HDR and brightness" of={["hdr"]} />
        </Stack>
      </Stacks>
      <Doors title="Everything the screen says" says={{ ...(modes ? { modes } : {}), ...(own ? { own } : {}), ...(raw ? { raw } : {}) }} />
    </>
  );
}
