// Files and pictures the person shows Ask with a question: a screenshot pasted or dropped on the message box, or a file
// picked in the app's own file dialog (a picture, a log, a settings file). The app reads each one once, as it's attached,
// from what the person handed it; nothing here ever takes a path from the model. What a file says was written by someone
// else, so a question with one counts as outside text for the rest of the chat (packages/ai/src/context.ts).

export type AttachmentKind = "image" | "text";
export type ImageType = "image/png" | "image/jpeg";

/** One file or picture on a question. Only on the person's own messages. */
export interface Attachment {
  name: string;
  kind: AttachmentKind;
  /** A picture's type as kept (the app turns other pictures into one of these), or "text/plain". */
  type: ImageType | "text/plain";
  /** The file's size in bytes, as the person handed it. */
  size: number;
  /** A picture: its bytes in base64, with no data: prefix. A text file: its text, cut at ATTACH_LIMITS.textChars. */
  data: string;
  /** A picture's size in pixels as kept, for the thumbnail. */
  width?: number;
  height?: number;
  /** The text was longer than Rig keeps, so the start of it was cut. */
  cut?: true;
}

export const ATTACH_LIMITS = {
  /** On one question. */
  perMessage: 4,
  /** A file Rig reads as text: the most it reads, in bytes, and the most characters it keeps. */
  textBytes: 4 * 1024 * 1024,
  textChars: 256 * 1024,
  /** Characters of one text file the model sees: the first `textHead` and the end. */
  modelChars: 60_000,
  textHead: 8_000,
  /** A picture as handed over, and as kept once Rig made it smaller (base64 counts about 4/3 of that). */
  imageBytes: 20 * 1024 * 1024,
  keptImageBytes: 3_750_000,
  /** The longest side Rig keeps a picture at: the model sees no more detail than this. */
  imageSide: 1568,
} as const;

/** Endings Rig reads as text: logs, settings and crash reports. Anything else that isn't a picture is refused. */
export const TEXT_ENDINGS = [".txt", ".log", ".ini", ".cfg", ".conf", ".json", ".xml", ".csv", ".md", ".yaml", ".yml", ".toml", ".reg", ".dmp.txt", ".nfo", ".inf", ".err", ".out", ".wer", ".bat", ".cmd", ".ps1", ".vdf"] as const;
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/bmp"] as const;

/** What the app's file dialog offers, as an `accept` list. */
export const ATTACH_ACCEPT = [...IMAGE_TYPES, ...TEXT_ENDINGS.filter((e) => e !== ".dmp.txt")].join(",");

const lower = (s: string) => s.toLowerCase();
/** Whether a file is one Rig reads as a picture, as text, or not at all, by its type and name. */
export function attachKind(name: string, type: string): AttachmentKind | null {
  if ((IMAGE_TYPES as readonly string[]).includes(lower(type))) return "image";
  const n = lower(name);
  if (TEXT_ENDINGS.some((e) => n.endsWith(e)) || lower(type).startsWith("text/")) return "text";
  return null;
}

/** Files Rig needn't be handed: crash dumps and event logs, which it reads on the PC itself. */
export const readsItself = (name: string) => /\.(?:e?dmp|mdmp|hdmp|evtx?)$/i.test(name);

/** Why Rig can't take files that are neither pictures nor text, named together. */
export function neitherWords(names: string[]): string {
  const short = names.map((n) => shortName(n));
  const list = short.length > 1 ? `${short.slice(0, -1).join(", ")} and ${short[short.length - 1]}` : short[0];
  return `Rig can read pictures and text files, like logs and settings files. ${list} ${short.length > 1 ? "are" : "is"} neither.`;
}

/** Why Rig can't take a file, in plain words, or null when it can. */
export function attachProblem(name: string, type: string, size: number): string | null {
  const kind = attachKind(name, type);
  if (!kind) return neitherWords([name]);
  if (kind === "image" && size > ATTACH_LIMITS.imageBytes) return `${shortName(name)} is too big for Rig to look at (${fileSize(size)}). Pictures up to ${fileSize(ATTACH_LIMITS.imageBytes)} work.`;
  if (kind === "text" && size > ATTACH_LIMITS.textBytes) return `${shortName(name)} is too big for Rig to read (${fileSize(size)}). Text files up to ${fileSize(ATTACH_LIMITS.textBytes)} work; Rig keeps the end of them.`;
  return null;
}

/** Keeps the end of a text that's longer than Rig keeps: a log's newest lines are at the end. */
export function keepText(text: string): { text: string; cut: boolean } {
  // A file read as text can still hold characters no text has; they'd only hide what's around them.
  // eslint-disable-next-line no-control-regex
  const clean = text.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
  return clean.length > ATTACH_LIMITS.textChars ? { text: clean.slice(-ATTACH_LIMITS.textChars), cut: true } : { text: clean, cut: false };
}

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} ${bytes === 1 ? "byte" : "bytes"}`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0).replace(/\.0$/, "")} MB`;
}

/** A paste this long goes on the question as a file, which keeps its end; in the box, only its start would reach the AI. */
export const PASTE_CHARS = 3000;
/** Its name on the chip. */
export const PASTED = "Pasted text.txt";

/** Pasted text as an attachment. */
export function pastedText(text: string): Attachment {
  const kept = keepText(text);
  return { name: PASTED, kind: "text", type: "text/plain", size: Math.min(new Blob([text]).size, ATTACH_LIMITS.imageBytes), data: kept.text, ...(kept.cut ? { cut: true as const } : {}) };
}

/** A file's name as a chip shows it: the folders and odd characters dropped, long names shortened in the middle. */
export function shortName(name: string, max = 40): string {
  // eslint-disable-next-line no-control-regex
  const base = (name.split(/[\\/]/).pop() ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim() || "file";
  if (base.length <= max) return base;
  const dot = base.lastIndexOf(".");
  const end = dot > 0 && base.length - dot <= 8 ? base.slice(dot) : "";
  return `${base.slice(0, max - end.length - 1)}…${end}`;
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const int = (v: unknown, max: number) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max ? v : undefined);

/**
 * The attachments on a question as they may be kept and sent: each checked field by field, anything malformed dropped,
 * at most `ATTACH_LIMITS.perMessage`. A saved chat is read back from the device, so this never trusts the shape it's given.
 */
export function cleanAttachments(raw: unknown): Attachment[] {
  if (!Array.isArray(raw)) return [];
  const out: Attachment[] = [];
  for (const r of raw) {
    if (out.length === ATTACH_LIMITS.perMessage) break;
    if (!r || typeof r !== "object") continue;
    const a = r as Record<string, unknown>;
    const name = typeof a.name === "string" ? shortName(a.name, 120) : "";
    const size = int(a.size, ATTACH_LIMITS.imageBytes);
    if (!name || size === undefined || typeof a.data !== "string") continue;
    if (a.kind === "image" && (a.type === "image/png" || a.type === "image/jpeg")) {
      if (a.data.length > (ATTACH_LIMITS.keptImageBytes * 4) / 3 + 4 || !BASE64.test(a.data)) continue;
      const width = int(a.width, 20_000), height = int(a.height, 20_000);
      out.push({ name, kind: "image", type: a.type, size, data: a.data, ...(width && height ? { width, height } : {}) });
    } else if (a.kind === "text" && a.type === "text/plain") {
      const kept = keepText(a.data);
      out.push({ name, kind: "text", type: "text/plain", size, data: kept.text, ...(kept.cut || a.cut === true ? { cut: true as const } : {}) });
    }
  }
  return out;
}

/** What a chip says under a file's name: "Picture · 240 KB" or "Text · 12 KB, the end kept". */
export function attachWords(a: Pick<Attachment, "kind" | "size" | "cut">): string {
  return `${a.kind === "image" ? "Picture" : "Text"} · ${fileSize(a.size)}${a.cut ? ", the end kept" : ""}`;
}

/** A text file as the model sees it: the start and the end of anything longer than it reads, with where it was cut. */
export function modelText(text: string): string {
  const max = ATTACH_LIMITS.modelChars, head = ATTACH_LIMITS.textHead;
  if (text.length <= max) return text;
  return `${text.slice(0, head)}\n\n[… ${text.length - max} characters left out here …]\n\n${text.slice(-(max - head))}`;
}
