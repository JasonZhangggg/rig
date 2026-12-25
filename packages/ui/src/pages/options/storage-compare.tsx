// Look C: the drives side by side, a column each and a row for each fact, so the odd one out shows.
import type { ReactNode } from "react";
import { factWords, figureOf, formatTemp, linkText, spaceText } from "@rig/core";
import { useTempUnit } from "../../state";
import { mbs, pcie, split, StorageShell, type Drive, type StorageProps } from "./storage-parts";

const Share = ({ of, look }: { of: number; look?: boolean }) => <i className={`osc-bar${look ? " look" : ""}`} aria-hidden="true"><b style={{ width: `${Math.min(100, Math.max(0, of * 100))}%` }} /></i>;

/** Its link now, and what holds it under what the drive can do. */
export function SlowLink({ x }: { x: Drive }) {
  const slow = x.link && x.linkMost && linkText(x.linkMost) !== linkText(x.link);
  if (!x.linkSay) return <>–</>;
  return slow ? <>{x.linkSay}<small> of {pcie(x.linkMost!).replace("PCIe ", "")}</small></> : <>{x.linkSay}</>;
}

export function StorageCompare(props: StorageProps) {
  const unit = useTempUnit(), t = (c: number | undefined) => (c === undefined ? undefined : formatTemp(c, unit));
  return (
    <StorageShell {...props} all>{({ list, tools }) => {
      const fastest = (of: (x: Drive) => number | undefined) => Math.max(1, ...list.map((x) => of(x) ?? 0)), rr = fastest((x) => x.ratedRead), rw = fastest((x) => x.ratedWrite);
      const slow = (x: Drive) => { const share = x.carries && x.carriesMost ? x.carries / x.carriesMost : 1; return share < 0.99 ? `${Math.abs(share - 0.5) < 0.02 ? "Half" : `${Math.round(share * 100)}% of its`} speed${x.slotCan ? `: slot is ${pcie(x.slotCan).replace(/ x\d+$/, "")}` : ""}` : undefined; };
      const count = (n: number | undefined) => (n === undefined ? undefined : n.toLocaleString("en-US"));
      const groups: [string, [string, (x: Drive) => ReactNode, string?][]][] = [
        ["Health", [
          ["Life left", (x) => x.life !== undefined && <><b className="mid">{x.life}%</b><Share of={x.life / 100} look={!!x.state.tone && x.life < 20} /></>],
          ["Lasts", (x) => x.lasts],
          ["Written", (x) => x.wrote !== undefined && <>{factWords(x.wrote, "bytes")}{x.rated && <small>of {factWords(x.rated, "bytes")} rated</small>}</>, "rating looked up"],
          ["Heat now", (x) => t(x.temp.now) && <>{t(x.temp.now)}<small>{x.temp.high !== undefined && `highest ${t(x.temp.high)}`}{x.warnAt !== undefined && `, limit ${t(x.warnAt)}`}</small></>],
        ]],
        ["Speed", [
          ["Link", (x) => <><SlowLink x={x} />{slow(x) && <em>{slow(x)}</em>}</>],
          ["Rated read", (x) => x.ratedRead !== undefined && <>{mbs(x.ratedRead).replace(/\.0$/, "")}<small>MB/s</small><Share of={x.ratedRead / rr} />{x.carries && x.ratedRead > x.carries * 1e6 && <em>{mbs(x.carries * 1e6)} at most on this link</em>}</>, "looked up"],
          ["Rated write", (x) => x.ratedWrite !== undefined && <>{mbs(x.ratedWrite).replace(/\.0$/, "")}<small>MB/s</small><Share of={x.ratedWrite / rw} />{x.carries && x.ratedWrite > x.carries * 1e6 && <em>{mbs(x.carries * 1e6)} at most on this link</em>}</>, "looked up"],
          ["Read now", (x) => x.read.now !== undefined && <>{mbs(x.read.now)}<small>MB/s{!!x.read.high && `, highest ${mbs(x.read.high)}`}</small></>],
          ["Write now", (x) => x.write.now !== undefined && <>{mbs(x.write.now)}<small>MB/s{!!x.write.high && `, highest ${mbs(x.write.high)}`}</small></>],
        ]],
        ["Use", [
          ["On for", (x) => x.fact("ssd.hours") !== undefined && <>{count(x.fact("ssd.hours"))}<small>hours</small></>],
          ["Starts", (x) => count(x.fact("ssd.cycles"))],
          ["Lost power", (x) => x.fact("ssd.unsafe") !== undefined && <>{count(x.fact("ssd.unsafe"))}<small>times</small></>],
          ["Flash", (x) => figureOf(x.unit, "ssd.nandType") && String(figureOf(x.unit, "ssd.nandType")!.value).replace(/,.*/, ""), "looked up"],
        ]],
      ];
      return (
        <>
          <table className="osc" aria-label="The drives side by side">
            <thead><tr><td />{list.map((x) => <th key={x.id} scope="col">{x.letters && `${x.letters} `}{x.name}</th>)}</tr></thead>
            <tbody>
              <tr className="lead"><th scope="row">Free</th>{list.map((x) => { const f = split(spaceText(x.free ?? x.d.sizeGb)); return <td key={x.id}><p className="om-big">{f.n}<small>{f.u}</small></p><Share of={x.free === undefined ? 0 : 1 - x.free / x.total} /><small>{x.free === undefined ? "Not in use" : `of ${spaceText(x.total)}, ${Math.round((1 - x.free / x.total) * 100)}% used`}</small></td>; })}</tr>
            </tbody>
            {groups.map(([title, rows]) => (
              <tbody key={title}>{rows.map(([name, of, said]) => { const cells = list.map(of); return cells.some(Boolean) && <tr key={name}><th scope="row">{name}{said && <small>{said}</small>}</th>{cells.map((c, i) => <td key={list[i].id}>{c || <span className="none">–</span>}</td>)}</tr>; })}</tbody>
            ))}
          </table>
          {tools}
        </>
      );
    }}</StorageShell>
  );
}
