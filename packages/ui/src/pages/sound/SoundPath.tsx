// How sound gets out: from the apps through Windows and the chip to the jack, or in from a microphone the other way, and
// over it one thousandth of a second with every sample drawn. The wave is a drawing. The dots are the real count.
import { useMemo, useState, type CSSProperties } from "react";
import { isTable, type UnitFacts } from "@rig/core";
import { useFact, type PlaceState } from "../../components/sheet";

export type StepId = "apps" | "mix" | "effects" | "chip" | "jack";
/** The jacks' own colors, by the names Windows' drivers give them. */
const JACKS: Record<string, string> = { green: "#6CC24A", pink: "#F28CB1", blue: "#4A90D9", black: "#2B2B2E", grey: "#9A9AA0", gray: "#9A9AA0", orange: "#F08A24", red: "#D64541", yellow: "#F2C230", white: "#F2F2F2", purple: "#8E6BBF" };
const kHz = (t?: string) => parseFloat(t ?? "") || undefined;
const wave = (t: number) => Math.sin(2 * Math.PI * (t * 1.05 + 0.02)) * 0.62 + Math.sin(2 * Math.PI * (t * 3.1 + 0.2)) * 0.24 + Math.sin(2 * Math.PI * (t * 7.3)) * 0.08;
const at = (t: number) => `${(t * 100).toFixed(2)} ${(50 - wave(t) * 46).toFixed(2)}`;
const SMOOTH = `M${Array.from({ length: 200 }, (_, i) => at(i / 199)).join("L")}`;
const MADE_FOR: Record<number, string> = { 44.1: "As on music CDs", 48: "As in games and films" };

export function SoundPath({ unit, place, steps }: { unit: UnitFacts; place: PlaceState; steps: readonly StepId[] }) {
  const words = useWords(unit), rate = kHz(useFact("audio.rate").text), bits = useFact("audio.bits").text, channels = useFact("audio.channels").text, formats = useFact("audio.formats").value;
  const takes = useMemo(() => (isTable(formats) ? [...new Set([...formats.rows.map((r) => kHz(String(r[0]))), rate])].filter((r): r is number => !!r).sort((a, b) => a - b) : []), [formats, rate]);
  const [tried, setTried] = useState<number | null>(null), shown = tried ?? rate;
  return (
    <section className="sound" aria-label={unit.kind === "input" ? "How sound gets in" : "How sound gets out"}>
      {rate !== undefined && shown !== undefined && (
        <>
          <div className="sound-top">
            <p className="sound-is"><b className="is-big">{rate}<small>kHz</small></b>{bits && <b>{parseFloat(bits) || bits}<small>{parseFloat(bits) ? "bit" : ""}</small></b>}{channels && <b>{channels}</b>}</p>
            {takes.length > 1 && (
              <div className="sound-rates" role="group" aria-label="Try a rate it takes">
                {takes.map((r) => <button key={r} type="button" aria-pressed={r === shown} onClick={() => setTried(r === rate ? null : r)}>{r}{r === rate && " now"}</button>)}
              </div>
            )}
          </div>
          <div className="sound-wave" title="A drawing, not your sound"><Samples key={shown} rate={shown} /></div>
          <p className="sound-count" role="status" title={MADE_FOR[shown]}>{Math.round(shown)} samples in 1 ms</p>
        </>
      )}
      {/* While the first read runs the wave has its room, so the steps under it don't jump. */}
      {rate === undefined && !Object.keys(unit.facts).length && <div className="sound-coming" aria-hidden="true" />}
      <div className="sound-path" role="group" aria-label="The way sound takes" style={{ "--steps": steps.length } as CSSProperties}>
        {steps.map((id) => {
          const { name, say, color } = words[id];
          return <button key={id} type="button" className={color ? "is-jack" : undefined} style={color ? ({ "--jack": color } as CSSProperties) : undefined} aria-pressed={place.at === id} onClick={() => place.pick(id)}><b>{name}</b><span>{say}</span></button>;
        })}
      </div>
    </section>
  );
}

function Samples({ rate }: { rate: number }) {
  const { stems, dots } = useMemo(() => {
    const n = Math.max(1, Math.round(rate)), ts = Array.from({ length: n + 1 }, (_, i) => i / n);
    return { stems: ts.map((t) => `M${(t * 100).toFixed(2)} 50V${(50 - wave(t) * 46).toFixed(2)}`).join(""), dots: ts.map((t) => `M${at(t)}h.001`).join("") };
  }, [rate]);
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`One thousandth of a second: ${Math.round(rate)} samples`}>
      <path className="wave-mid" d="M0 50H100" /><path className="wave-line" d={SMOOTH} /><path className="wave-stems" d={stems} /><path className="wave-dots" d={dots} strokeWidth={rate > 100 ? 4 : rate > 50 ? 5 : 7} />
    </svg>
  );
}

/** What each step is called on this device, and what the sound is there. */
function useWords(unit: UnitFacts): Record<StepId, { name: string; say?: string; color?: string }> {
  const exclusive = useFact("audio.exclusive").text, mix = useFact("audio.mix").text, effects = useFact("audio.effects").text, codec = useFact("audio.codec").text, adapter = useFact("audio.adapter").text, rate = useFact("audio.rate").text, bits = useFact("audio.bits").text;
  const jack = useFact("audio.jack").text, color = useFact("audio.jackColor").text, plugged = useFact("audio.plugged").value;
  return {
    apps: { name: "Your apps", say: exclusive === "Yes" ? "Can take it over" : "Share it" },
    mix: { name: unit.kind === "input" ? "Windows" : "Windows mixes", say: mix?.replace("floating point", "float") },
    effects: { name: "Effects", say: effects ?? "Not reported" },
    chip: { name: (codec ?? adapter ?? "Sound chip").replace(/\(R\)/g, ""), say: [bits, rate].filter(Boolean).join(", ") },
    jack: { name: [jack, color?.toLowerCase()].filter(Boolean).join(", ") || "Jack", say: plugged === true ? "Plugged in" : plugged === false ? "Nothing plugged in" : undefined, color: color ? JACKS[color.toLowerCase()] : undefined },
  };
}
