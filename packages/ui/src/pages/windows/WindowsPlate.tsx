// A plate: which Windows this is, then what stands guard from power-on up, in the order it starts.
import type { ReadingId } from "@rig/core";
import { useSheet } from "../../components/sheet";
import { Dash, LookMark, Tick } from "../../components/sheet/parts";
import { useTip } from "../../components/Tip";
import { dateText } from "../../dateText";

export interface Guard { id: string; name: string; /** What it is, in the fact's own words. Undefined: Windows doesn't say. */ says?: string; state: "on" | "off" | "look" | "none" }

/** The six, read from their facts by id. Off is amber where games and Windows Security ask for it, and plain for the layers under those. */
export function guardsOf(text: (id: ReadingId) => string | undefined): Guard[] {
  const one = (id: "secureBoot" | "vbs" | "hvci" | "bootMode" | "iommu" | "hypervisor", name: string, on: RegExp, asked: boolean, says = text(`windows.${id}`)): Guard => ({ id: `windows.${id}`, name, says, state: says === undefined ? "none" : on.test(says) ? "on" : asked ? "look" : "off" });
  const boot = text("windows.bootMode"), iommu = text("windows.iommu"), kind = /\((VT-d|AMD-Vi)\)/.exec(iommu ?? "")?.[1];
  return [
    { ...one("bootMode", boot ?? "Boot mode", /UEFI/, true), ...(boot ? { says: "Boot mode" } : {}) },
    one("secureBoot", "Secure Boot", /^On/, true),
    one("iommu", kind ?? "IOMMU", /^On/, false, iommu && (/^On/.test(iommu) ? "On" : "Off")),
    one("hypervisor", "Hyper-V hypervisor", /^Running/, false),
    one("vbs", "Core isolation (VBS)", /^Running/, false),
    one("hvci", "Memory integrity", /^On/, true),
  ];
}

const SAID = ["edition", "version", "build", "bits", "channel", "installed", "uptime"] as const;
export function WindowsPlate() {
  const { rows } = useSheet(), tip = useTip(), text = (id: string) => rows.get(id)?.text;
  const [edition, version, build, bits, channel, installed, uptime] = SAID.map((f) => text(`windows.${f}`));
  const ran = /^(\S+) (\S+) \((.+)\)$/.exec(uptime ?? ""), since = ran && Date.parse(`${ran[1]}T${ran[2]}`);
  return (
    <section className="plate" aria-label="This Windows">
      <div className="plate-a">
        <div><h2 data-fact="windows.edition">{edition ?? "Windows"}</h2><p>{bits && <span data-fact="windows.bits">{bits}</span>}{channel && <span data-fact="windows.channel">{channel}</span>}</p></div>
        <div><b data-fact="windows.version">{version ?? "–"}</b><p>{build && <span data-fact="windows.build">Build {build}</span>}</p></div>
        <dl>
          {uptime && <div data-fact="windows.uptime"><dt>Running for</dt><dd>{ran ? ran[3].replace(/^(\d+ days? \d+ h) \d+ min$/, "$1") : uptime}</dd>{!!since && <dt>since {dateText(since, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</dt>}</div>}
          {installed && <div data-fact="windows.installed"><dt>Installed</dt><dd>{installed}</dd></div>}
        </dl>
      </div>
      <ol className="plate-g" aria-label="From power-on up">
        {guardsOf(text).map((g) => (
          <li key={g.id} className={`is-${g.state}`} data-fact={g.id} tabIndex={0} {...tip.on({ title: g.name, note: rows.get(g.id)?.what })}>
            <i aria-hidden="true">{g.state === "on" ? <Tick /> : g.state === "look" ? <LookMark /> : <Dash />}</i><b>{g.name}</b><span>{g.says ?? "Not reported"}</span>
          </li>
        ))}
      </ol>
      {tip.node}
    </section>
  );
}
