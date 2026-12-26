// A drive's life so far, in short lines. Each number is a button: its card says what the counter means, and a press opens
// the whole health table on it.
import { Fragment, useMemo } from "react";
import { driveStory, type HealthRecord, type UnitFacts } from "@rig/core";
import { useTip } from "../../components/Tip";
import { useTempText } from "../../state";

export function DriveStory({ unit, record, onOpen }: { unit: UnitFacts; record: HealthRecord | null; onOpen: (counter: string) => void }) {
  const lines = useMemo(() => driveStory(unit), [unit]), tip = useTip(), inUnit = useTempText();
  if (!lines.length) return null;
  return (
    <dl className="tale">
      {lines.map((l) => (
        <div key={l.id}>
          <dt>{l.title}</dt>
          <dd>{l.bits.map((b, i) => {
            const c = record?.rows.find((r) => r.id === b.counter), value = inUnit(b.value), says = `${value}${b.words && ` ${b.words}`}`;
            return (
              <Fragment key={b.fact}><span data-fact={b.fact} className={b.tone ? `is-${b.tone}` : undefined}>
                {c ? <button type="button" className="tale-n num" aria-haspopup="dialog" aria-label={`${says}. ${c.name}`} onClick={() => { tip.hide(); onOpen(c.id); }}
                  onPointerEnter={(e) => { if (e.pointerType === "mouse") tip.show(e.currentTarget, { title: c.name, note: inUnit(c.says) }); }} onPointerLeave={tip.hide} onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) tip.show(e.currentTarget, { title: c.name, note: inUnit(c.says) }); }} onBlur={tip.hide}>{value}</button>
                  : <b className="num">{value}</b>}
                {b.words && ` ${b.words}`}
              </span>{i < l.bits.length - 1 && ", "}</Fragment>
            );
          })}</dd>
        </div>
      ))}
      {tip.node}
    </dl>
  );
}
