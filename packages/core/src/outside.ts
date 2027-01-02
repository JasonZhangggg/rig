// What a chat read that someone else may have written ("outside text"). Whether anything was read decides what Rig does
// (`tainted`); what kind it was is kept beside it only so the person is told what Rig really read.

/** Each kind as the card names it after "Rig read", from furthest outside this PC to nearest. */
const WORDS = {
  web: "a web page",
  attachment: "a picture or file you attached",
  app: "app windows on this PC",
  manual: "a manual",
  recording: "a recording from this PC",
  log: "logs on this PC",
  command: "what a command on this PC printed",
  setting: "settings and details on this PC",
} as const;

/** `unknown`: something was read, or may have been, and Rig can't say what. */
export type OutsideKind = keyof typeof WORDS | "unknown";

const ORDER = Object.keys(WORDS) as (keyof typeof WORDS)[];

/** The kinds kept for a chat that read outside text. None, or a kind this Rig doesn't know, counts as unknown. */
export function outsideKinds(kept: unknown): OutsideKind[] {
  const list = Array.isArray(kept) && kept.length ? kept : ["unknown"];
  return [...new Set(list.map((k): OutsideKind => ORDER.find((x) => x === k) ?? "unknown"))];
}

/** What was read, in a few words, or null when Rig can't name all of it. */
function named(kept: unknown): string | null {
  const kinds = outsideKinds(kept);
  if (kinds.includes("unknown")) return null;
  const [first, second, more] = ORDER.filter((k) => kinds.includes(k)).map((k) => WORDS[k]);
  return more ? `${first}, ${second} and more` : second ? `${first} and ${second}` : first;
}

/** What a card, or a plan, made after Rig read outside text says over the change. `kept` is its `outside`. */
export function outsideNotice(kept: unknown, about: "change" | "plan" = "change"): string {
  const what = named(kept);
  const check = about === "plan" ? "Check each step is what you asked for." : "Check it's what you asked for.";
  return `${what ? `Rig read ${what} before suggesting this.` : "This was suggested after reading outside text, like a web page."} ${check}`;
}

/** Why a red card asks for its typed word after outside text, or null to keep the rules' own words (`taintedReason`). */
export function outsideReason(kept: unknown): string | null {
  const what = named(kept);
  return what && `In this chat Rig read ${what}, so it asks you to type the word before this runs.`;
}
