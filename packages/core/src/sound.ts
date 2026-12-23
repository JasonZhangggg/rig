// Sound on My PC's Devices tab: the speakers and microphones Windows has, which one each app uses by default, a test
// sound and a microphone meter.
//
// The helper reads the endpoints through Windows' own audio interface (helper/RigHelper/Audio.cs), with the devices:
// each one's id ({0.0.0.…}.{…} for an output, {0.0.1.…}.{…} for an input), its name as Windows' sound settings show it,
// and whether it's the default for apps and for calls. Only reads.
//
// The native op `audioDefault` makes one endpoint the default for everything (apps, media and calls), the way Windows'
// sound settings do, as the person. The helper reads the defaults first, and Undo sets each back exactly, so it's tier 1.
//
// The test sound and the microphone meter change nothing: the helper plays a short chime on that one speaker, or listens
// to that one microphone for half a second and answers only how loud it was, never the sound itself (`audio.play`,
// `audio.listen`). They go straight to the helper like a read, with no card.

import type { NativeRule } from "./change";

export type SoundFlow = "render" | "capture";

/** One speaker or microphone, as Windows' sound settings list it. */
export interface Endpoint {
  /** Windows' endpoint id: {0.0.0.00000000}.{guid} for an output, {0.0.1.00000000}.{guid} for an input. */
  id: string;
  name: string;
  /** The default for apps and media. */
  isDefault: boolean;
  /** The default for calls (Windows' "communications" device). */
  isCalls: boolean;
}

export interface Sound { outputs: Endpoint[]; inputs: Endpoint[] }

/** Makes one speaker or microphone the default for apps, media and calls. */
export interface AudioDefaultOp {
  name: "audioDefault";
  flow: SoundFlow;
  /** The endpoint's id, as the devices read gives it. */
  endpoint: string;
}

const ENDPOINT = /^\{0\.0\.([01])\.00000000\}\.\{[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}$/i;

/** Whether an id is an endpoint of this flow: an output's starts {0.0.0., an input's {0.0.1.. */
export const endpointFlow = (id: string): SoundFlow | null => {
  const m = ENDPOINT.exec(id);
  return m ? (m[1] === "0" ? "render" : "capture") : null;
};

/** The device Windows lists for an endpoint, whose instance id Device Manager and pnputil take. */
export const endpointDevice = (id: string) => `SWD\\MMDEVAPI\\${id}`;

/** Whether a device's instance id is a microphone's: a speaker's holds {0.0.0.…} in its place. */
export const isMicrophoneId = (id: string) => /\\MMDEVAPI\\\{0\.0\.1\./i.test(id);

export const SOUND_WORDS = {
  render: { thing: "speaker", things: "Output", title: (n: string) => `Use ${n} for sound`, done: (n: string) => `Made ${n} the default speaker`, place: "Default speaker" },
  capture: { thing: "microphone", things: "Input", title: (n: string) => `Use ${n} as your microphone`, done: (n: string) => `Made ${n} the default microphone`, place: "Default microphone" },
  why: "Changes which device apps use. Rig noted the defaults now and puts each one back exactly on Undo.",
  undo: "Yes. Undo sets the default back for apps and for calls, exactly as they were.",
} as const;

function canonical(raw: Record<string, unknown>): AudioDefaultOp | string {
  const endpoint = typeof raw.endpoint === "string" ? raw.endpoint.trim() : "";
  const flow = endpointFlow(endpoint);
  if (!flow) return "endpoint must be a speaker's or microphone's id from the devices read, like {0.0.0.00000000}.{…}.";
  if (raw.flow !== "render" && raw.flow !== "capture") return "flow must be render (a speaker) or capture (a microphone).";
  if (raw.flow !== flow) return raw.flow === "render" ? "That id is a microphone's, not a speaker's." : "That id is a speaker's, not a microphone's.";
  return { name: "audioDefault", flow, endpoint: endpoint.toLowerCase() };
}

/**
 * The helper's line for the defaults (Audio.cs Preview): "Default: Speakers (Realtek) | Calls: Headset | Picked: Headset".
 * Picked is the endpoint the op names, read by the helper, so the card's After is Windows' own name for it.
 */
export function soundLine(line: string | undefined): { default: string; calls: string; picked: string } | null {
  const m = /^Default: (.*) \| Calls: (.*) \| Picked: (.*)$/.exec(line?.trim() ?? "");
  return m ? { default: m[1], calls: m[2], picked: m[3] } : null;
}

function rows(op: AudioDefaultOp, before?: string, after?: string): [string, string, string][] {
  const b = soundLine(before), a = soundLine(after);
  const place = SOUND_WORDS[op.flow].place;
  const picked = a?.picked ?? b?.picked ?? "The one you picked";
  const out: [string, string, string][] = [[place, b?.default ?? "As it is now", a?.default ?? picked]];
  // Calls only shows when it differs, which is when a person set it apart on purpose.
  if (b && b.calls !== b.default) out.push(["For calls", b.calls, a?.calls ?? picked]);
  return out;
}

export const audioDefaultRule: NativeRule<AudioDefaultOp> = {
  canonical,
  tier: () => 1,
  reasons: () => [SOUND_WORDS.why],
  title: (op) => (op.flow === "render" ? "Changed the default speaker" : "Changed the default microphone"),
  rows,
};

// ----- The test sound and the microphone meter -----

export type SoundTestReply =
  /** The chime played on that speaker. */
  | { kind: "played" }
  /** How loud the microphone was, 0 to 100, every 50 ms for half a second. */
  | { kind: "heard"; levels: number[] }
  /** privacy: Windows' privacy settings stop desktop apps using the microphone. gone: it isn't plugged in now. */
  | { kind: "failed"; reason: "privacy" | "gone" | "busy" | "other"; message: string }
  | { kind: "unsupported"; reason: "elsewhere" | "update" };

/** The helper's answer, read as outside data. */
export function cleanSoundTest(raw: unknown): SoundTestReply {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (r.played === true) return { kind: "played" };
  if (Array.isArray(r.levels)) {
    const levels = r.levels.slice(0, 40).map((v) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 0));
    return { kind: "heard", levels };
  }
  const reason = r.reason === "privacy" || r.reason === "gone" || r.reason === "busy" ? r.reason : "other";
  return { kind: "failed", reason, message: SOUND_FAILED[reason] };
}

export const SOUND_FAILED: Record<"privacy" | "gone" | "busy" | "other", string> = {
  privacy: "Windows is blocking apps from the microphone. Open Settings, Privacy & security, Microphone, and turn on Let desktop apps access your microphone.",
  gone: "Windows doesn't see it now. Check it's plugged in or connected, then try again.",
  busy: "Another app is using it on its own right now. Close that app, then try again.",
  other: "Windows didn't let Rig use it just now. Try again in a moment.",
};

/** A level loud enough to say Rig heard you: on the helper's scale (-60 dB is 0, full is 100), about -42 dB, a quiet voice near the microphone and above a quiet room. */
export const HEARD_LEVEL = 30;

/** The defaults' names for a summary line: "Speakers (Realtek USB Audio)", or null when none is set. */
export const defaultOf = (list: readonly Endpoint[]) => list.find((e) => e.isDefault) ?? null;

const text = (v: unknown, max = 120) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** The helper's endpoints, read as outside data: ids that aren't endpoints of the right flow and blank names are dropped. */
export function cleanSound(raw: unknown): Sound | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as { outputs?: unknown; inputs?: unknown };
  const list = (v: unknown, flow: SoundFlow): Endpoint[] => {
    const seen = new Set<string>();
    const out: Endpoint[] = [];
    for (const x of Array.isArray(v) ? v.slice(0, 40) : []) {
      const o = (x ?? {}) as Record<string, unknown>;
      const id = text(o.id, 80).toLowerCase(), name = text(o.name);
      if (!name || endpointFlow(id) !== flow || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, name, isDefault: o.isDefault === true, isCalls: o.isCalls === true });
    }
    return out;
  };
  return { outputs: list(r.outputs, "render"), inputs: list(r.inputs, "capture") };
}
