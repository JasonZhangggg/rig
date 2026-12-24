// Sound: a headset left in its call mode. Sample rates and enhancements have no figure or finding to go by, so nothing is said.
import { isVm } from "../gate";
import { ORDER, type Advice } from "../model";
import { sources, type Rule, type RuleBook } from "../rule";

const from = sources({
  format: { url: "https://learn.microsoft.com/en-us/windows/win32/coreaudio/device-formats", what: "Every app plays through the output's own format", read: "2026-12-24" },
});

/** A headset's microphone mode sends sound at phone quality, 8 or 16 kHz in mono. */
const CALL_KHZ = 16;
const callMode: Rule = {
  id: "sound.call",
  advise(l): Advice | null {
    const u = l.units("audio").find((x) => x.main && x.kind !== "input"), rate = l.text("audio.rate", u), khz = parseFloat(rate ?? "");
    if (isVm(l) || !u || !(khz <= CALL_KHZ) || !/mono/i.test(l.text("audio.channels", u) ?? "")) return null;
    return {
      id: "sound.call", part: "audio", unit: u.id, title: "Headset call mode", order: ORDER.big, state: "try", set: [{ what: "Output", now: `${rate}, mono`, to: "The headset's stereo output", where: "Settings, System, Sound" }],
      gain: "Full sound quality", risk: "none", steps: ["Pick the headset's stereo output.", "In calls, use another microphone to keep it."], test: ["Play some music."], undo: ["Pick the hands-free output again."],
      basis: [{ kind: "read", say: `This output runs at ${rate} in mono.` }, { kind: "maker", say: "Microsoft: every app plays through that format.", url: from.format.url }],
    };
  },
};
export const soundRules: RuleBook = { sources: from, rules: [callMode] };
