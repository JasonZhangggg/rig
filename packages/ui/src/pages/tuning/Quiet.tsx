// What needs nothing: set right already, or out of reach on this PC. A short line each, folded while there's something to try.
import { useId, useState } from "react";
import { machineWord, type Advice } from "@rig/core";
import { useAppSelector } from "../../state";

const splits = (advice: readonly Advice[]) => ({ right: advice.filter((a) => a.state === "right"), cant: advice.filter((a) => a.state === "blocked") });
function Lines({ list }: { list: readonly Advice[] }) {
  return <dl className="tu-lines-dl">{list.map((a) => <div key={`${a.id} ${a.unit}`}><dt>{a.title}</dt><dd>{a.state === "right" ? a.is ?? "Yes" : a.state === "blocked" ? <>{a.by}{a.costs && <span>{a.costs}</span>}</> : null}</dd></div>)}</dl>;
}
function Fold({ title, list, opened }: { title: string; list: readonly Advice[]; opened?: boolean }) {
  const [open, setOpen] = useState(!!opened), id = useId();
  if (!list.length) return null;
  return (
    <section className="tu-fold">
      <h2><button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{title} <span>{list.length}</span></button></h2>
      <div id={id} hidden={!open}><Lines list={list} /></div>
    </section>
  );
}
export function Quiet({ advice, opened }: { advice: readonly Advice[]; /** They start open: they're all there is to say. */ opened?: boolean }) {
  const { right, cant } = splits(advice), kind = useAppSelector((c) => c.pc.kind, Object.is);
  return right.length || cant.length ? <div className="tu-quiet"><Fold title="Already right" list={right} opened={opened} /><Fold title={`Can't on this ${machineWord(kind)}`} list={cant} opened={opened} /></div> : null;
}
