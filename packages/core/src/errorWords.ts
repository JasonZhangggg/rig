// Why a change failed, in one plain line, from what PowerShell printed. PowerShell wraps its error at the console's
// width and follows it with where it happened and its own codes, so the reason is the words before those.

/** What an older Rig's policy script said when it stopped on a PC a work or school manages. Now the helper refuses it before it can run. */
export const MANAGED_WORDS = "This PC is managed by a work or school (it is joined to a domain or enrolled in device management), so Rig won't change its policies. Ask whoever manages it.";

export interface ErrorReason {
  /** The reason, on one line. Empty when nothing was printed. */
  words: string;
  /** The words are Rig's own, from a check it put in the script, so they carry nothing from outside. */
  own: boolean;
  /** Who runs this PC doesn't let this change happen, so another way round it isn't Rig's to take. */
  blocked: boolean;
}

const REASON_MAX = 300;
const letters = (t: string) => t.replace(/\s/g, "");
/** What PowerShell puts in front of a message: the command, program or script that said it. */
const BY = /^(?:[A-Za-z]+-[A-Za-z0-9]+|[\w.-]+\.exe|[A-Za-z]:\\.+?\.ps1) : ?/;
/** Where PowerShell's message ends: "At C:\…ps1:3 char:231", "At line:1", or its "+ ..." lines. */
const AFTER = /^(At (line:\d|[A-Za-z]:\\|\\\\)|\s*\+ )/;

export function errorReason(printed: string): ErrorReason {
  const lines = printed.replace(/\r\n?/g, "\n").split("\n");
  const end = lines.findIndex((l) => AFTER.test(l));
  // With PowerShell's own marks, the message is the lines just before them: what ran earlier may have printed too.
  let from = 0;
  for (let i = end - 1; i >= 0; i--) if (!lines[i].trim() || BY.test(lines[i])) { from = lines[i].trim() ? i : i + 1; break; }
  const kept = (end < 0 ? lines : lines.slice(from, end)).map((l) => l.trim()).filter(Boolean);
  const text = (end < 0 ? kept.slice(-3) : kept).join(" ").replace(/\s+/g, " ").trim().replace(BY, "");
  // The wrap can fall inside a word, so Rig's own words are known by their letters.
  const own = letters(text) === letters(MANAGED_WORDS);
  return { words: own ? MANAGED_WORDS : text.length > REASON_MAX ? `${text.slice(0, REASON_MAX - 1).trimEnd()}…` : text, own, blocked: own };
}
