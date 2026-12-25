// The way out: this PC, its link, the router, the internet. The link is as thick as it's fast. Past the router Rig knows
// only what its check measured, so there's a question mark until it's asked. The dots are the check itself: out and back
// while it runs, then once more at the pace each really answered in, against the other.
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { dnsOwner, factOf, factRow, networkChain, type ChainNode, type PingResult, type UnitFacts } from "@rig/core";
import { reducedMotion } from "../../appearance";
import { useFact, type PlaceState } from "../../components/sheet";
import { useTip } from "../../components/Tip";
import { useLoops } from "../../motion";
import { useApp } from "../../state";
import { dateText } from "../../dateText";
import { Piece, PlainRows } from "../plainRows";
import { networkHead, megabits } from "./NetworkSheet";
import type { Check } from "./useCheck";

const Art = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 84 84" aria-hidden="true">{children}</svg>;
const TOWER = <Art><rect className="o1" x="20" y="6" width="44" height="72" rx="6" /><rect className="o3" x="26" y="12" width="32" height="46" rx="3" /><circle className="oh" cx="42" cy="68" r="3" /></Art>;
const LAPTOP = <Art><rect className="o1" x="12" y="18" width="60" height="40" rx="5" /><rect className="o3" x="16" y="22" width="52" height="32" rx="2" /><path className="o2" d="M4 62h76l-4 6H8z" /></Art>;
const ROUTER = <Art><path className="way-aerial" d="M20 44V12M64 44V12" /><rect className="o1" x="8" y="42" width="68" height="28" rx="7" /><circle className="oh" cx="20" cy="56" r="2.6" /><circle className="oh" cx="30" cy="56" r="2.6" /><circle className="o4" cx="40" cy="56" r="2.6" /></Art>;
const GLOBE = <Art><circle className="o1" cx="42" cy="42" r="34" /><path className="way-lines" d="M8 42h68M42 8c-22 20-22 48 0 68M42 8c22 20 22 48 0 68M14 24h56M14 60h56" /></Art>;

/** What the check says of a place: its time, or why it has none. */
const node = (chain: ChainNode[] | undefined, id: ChainNode["id"]) => chain?.find((n) => n.id === id);
const bad = (n?: ChainNode) => n?.tone === "bad" || n?.tone === "warn";
const said = (n?: ChainNode) => (!n ? "Not checked" : n.value === "—" ? n.sub : n.value);
/** The pings that never came back, of those sent. A place that never answers any doesn't answer pings, which isn't a loss. */
const lostOf = (...all: (PingResult | null)[]) => all.reduce((n, p) => (p?.received ? { gone: n.gone + p.sent - p.received, of: n.of + p.sent } : n), { gone: 0, of: 0 });

export function WayOut({ unit, place, check }: { unit: UnitFacts; place: PlaceState; check: Check }) {
  const { pc, set } = useApp(), tip = useTip();
  const speed = useFact("network.speed").text, band = useFact("network.band").text, channel = useFact("network.channel").text, down = useFact("network.received").text, up = useFact("network.sent").text, name = useFact("network.name").text;
  const wifi = unit.kind === "wifi", off = factOf(unit, "network.state") === false, r = check.reading, chain = r && networkChain(r);
  const head = networkHead((id) => { const v = factRow(unit, id)?.value; return typeof v === "number" ? `${v}%` : typeof v === "string" ? v : v === false ? "No" : undefined; }, unit);
  const router = node(chain, "router"), net = node(chain, "internet"), dns = node(chain, "dns"), lost = r && lostOf(r.gateway, r.internet);
  const trouble = chain?.some(bad);
  const press = (id: string) => ({ "aria-pressed": place.at === id, onClick: () => place.pick(id) });
  const mb = megabits(speed), line = mb > 2500 ? 1000 : 100;
  return (
    <section className={`way${off ? " is-off" : ""}`} aria-label="The way out">
      <div className="way-path" role="group" aria-label="Places on the way">
        <button type="button" className="way-node" {...press("pc")}>{pc.kind === "laptop" ? LAPTOP : TOWER}<b>This PC</b><span>{name ?? "–"}</span></button>
        <button type="button" className={`way-link${wifi ? " is-air" : ""}${off || !mb ? " is-cut" : ""}${head.look || (off && unit.main) ? " is-look" : ""}`} {...press("link")}
          {...(mb ? { onPointerEnter: (e) => { if (e.pointerType !== "touch") tip.show(e.currentTarget, { title: wifi ? "Wi-Fi" : "Cable", note: `Down on top, up under it. One line is ${line === 1000 ? "1 Gb/s" : "100 Mb/s"}.` }); }, onPointerLeave: tip.hide } : {})}>
          <b>{off ? "Not connected" : speed ? <Speed text={speed} /> : "?"}</b>
          <i style={{ "--lines": Math.max(1, Math.round(mb / line)) } as CSSProperties} />
          <span>{wifi ? [band, channel && `channel ${channel}`].filter(Boolean).join(", ") || "Wi-Fi" : "Cable"}</span>
        </button>
        <button type="button" className={`way-node${bad(router) ? " is-look" : ""}`} {...press("router")}>{ROUTER}<b>Router</b><span>{off ? "–" : said(router)}</span></button>
        <button type="button" className={`way-link is-thin${net && net.tone !== "bad" ? "" : " is-cut"}${bad(net) ? " is-look" : ""}`} {...press("internet")}>
          <b>{off ? "–" : !net ? "?" : net.value === "—" ? net.sub : <Speed text={net.value} />}</b><i style={{ "--lines": 1 } as CSSProperties} /><span>{net && net.value !== "—" ? "There and back" : ""}</span>
        </button>
        <button type="button" className={`way-node${bad(net) ? " is-look" : ""}`} {...press("internet")}>{GLOBE}<b>Internet</b><span>{off ? "–" : net ? net.sub : "Not checked"}</span></button>
        <Pings check={check} />
      </div>
      <div className="way-foot">
        <dl className="lp-figs">
          {down && <div><dt>Downloaded</dt><dd><Speed text={down} /></dd></div>}
          {up && <div><dt>Uploaded</dt><dd><Speed text={up} /></dd></div>}
          {!off && <><div className={bad(dns) ? "is-look" : undefined}><dt>Names (DNS)</dt><dd>{dns ? <Speed text={dns.value} /> : "?"}</dd></div>
            <div className={lost && lost.gone > 1 ? "is-look" : undefined}><dt>Lost</dt><dd>{!lost ? "?" : lost.gone ? <>{lost.gone}<small>of {lost.of}</small></> : lost.of ? "None" : "?"}</dd></div></>}
        </dl>
        {check.run && <div className="way-do" role="status">
          {check.failed && <span>{check.failed}</span>}
          {trouble && !head.look && <button type="button" className="btn sm primary" onClick={() => set({ netCheck: true })}>See what to try</button>}
          <button type="button" className="btn sm" disabled={check.checking} onClick={check.run}>{check.checking ? "Checking" : "Check now"}</button>
        </div>}
      </div>
      {tip.node}
    </section>
  );
}

/** "2.4 Gb/s" with its unit small. */
const Speed = ({ text }: { text: string }) => { const m = /^([<\d.,]+)\s*(.+)$/.exec(text); return m ? <>{m[1]}<small>{m[2]}</small></> : <>{text}</>; };

const OUT = [{ transform: "translateX(0)" }, { transform: "translateX(100%)", offset: 0.5 }, { transform: "translateX(0)" }];
const HALF = [{ transform: "translateX(0)" }, { transform: "translateX(50%)", offset: 0.5 }, { transform: "translateX(0)" }];
/** The slower of the two answers takes this long to draw, and the other its share of it. */
const LONGEST = 1600;
function Pings({ check: { checking, reading } }: { check: Check }) {
  const host = useRef<HTMLDivElement>(null), loops = useLoops(host), was = useRef(reading);
  useEffect(() => {
    if (!checking || !host.current) return;
    const run = [...host.current.children].map((el, i) => loops.add(el, i ? OUT : HALF, i ? 1400 : 700));
    run.forEach((l) => l.pace(1));
    return () => run.forEach((l) => l.stop());
  }, [checking, loops]);
  useEffect(() => {
    if (was.current === reading) return;
    was.current = reading;
    const ms = [reading?.gateway?.avgMs, reading?.internet.avgMs], most = Math.max(...ms.map((m) => m ?? 0));
    if (!most || reducedMotion() || document.hidden || !host.current) return;
    const run = [...host.current.children].flatMap((el, i) => { const m = ms[i]; return m == null || typeof el.animate !== "function" ? [] : [el.animate([...(i ? OUT : HALF)].map((f) => ({ ...f, opacity: 1 })), { duration: Math.max(120, (m / most) * LONGEST), easing: "linear" })]; });
    return () => run.forEach((a) => a.cancel());
  }, [reading]);
  return <div ref={host} className={`way-pings${checking ? " is-on" : ""}`} aria-hidden="true"><i /><i /></div>;
}

/** Past the router: what the check asked and what came back. */
export function Outside({ check: { reading: r } }: { check: Check }) {
  return (
    <Piece title="Past the router">
      <PlainRows label="Past the router" rows={[
        { id: "net.speed", label: "Speed", text: "Not measured", what: "Rig doesn't test how fast your internet is." },
        { id: "net.at", label: "Checked", text: r ? dateText(r.at, { hour: "numeric", minute: "2-digit" }) : "Not yet" },
        r && { id: "net.lost", label: "Answered", text: `${r.internet.received} of ${r.internet.sent}` },
        r && { id: "net.dns", label: "Names from", text: dnsOwner(r.adapter?.dnsServers, r.adapter?.dnsByHand) ?? "Not said", what: "Which server turns website names into addresses." },
        r && { id: "net.vpn", label: "VPN", text: r.vpn?.name ?? "None" },
      ]} />
    </Piece>
  );
}
