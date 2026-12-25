// GPU-Z's camera: the part's sheet as a picture to post, drawn on a canvas so it looks the same from the app and any
// browser. Always light and 1000 px wide, with what read it and when, and never a serial number.
import type { Sheet } from "@rig/core";

export interface PictureCard { title: string; /** Whose it is, where a part has several units: said quietly after the title, cut to fit. */ of?: string; rows: [name: string, value: string][] }
export interface Picture { kind: string; name: string; by: string; when: string; cards: PictureCard[] }

/** A long value or a long list says more than a picture can. */
const FITS = 60;
/** The front groups of a sheet as cards. The deep ones, serial numbers and tables stay behind. */
export const pictureCards = (sheet: Sheet, words: (t: string) => string = (t) => t, also: readonly string[] = []): PictureCard[] =>
  sheet.groups.filter((g) => !g.deep || also.includes(g.id)).map((g) => ({
    title: g.title,
    rows: g.rows.flatMap((r): [string, string][] => (r.text === undefined || r.serial || r.text.length > FITS || (typeof r.value === "object" && !Array.isArray(r.value)) ? [] : [[r.label, words(r.text)]])),
  })).filter((c) => c.rows.length > 0);

const W = 1000, PAD = 28, GAP = 16, COLS = 3, COL = (W - 2 * PAD - (COLS - 1) * GAP) / COLS, IN = 18, ROW = 26, HEAD = 40, FOOT = 12, TOP = 100;
/** Room at the top right for the version and the time. */
const STAMP = 210;
const FONT = '"IBM Plex Sans Variable", system-ui, "Segoe UI", sans-serif';
/** Light, whatever the app is set to: a picture ends up on someone else's page. */
const INK = { ground: "#F5F5F7", card: "#FFFFFF", text: "#0D0D0D", second: "#303030", quiet: "#5D5D5D", rule: "#EBEBEB", brand: "#0071E3" };

interface Placed { card: PictureCard; col: number; y: number; h: number; lines: string[][] }
/** Each card in the shortest column so far, its values broken where they don't fit beside their names. */
export function placeCards(cards: readonly PictureCard[], width: (text: string, bold: boolean) => number): { placed: Placed[]; height: number } {
  const ends = Array.from({ length: COLS }, () => TOP);
  const placed = cards.map((card): Placed => {
    const lines = card.rows.map(([name, value]) => wrap(value, COL - 2 * IN - width(name, false) - 12, (t) => width(t, true)));
    const h = HEAD + lines.reduce((n, l) => n + ROW + (l.length - 1) * 18, 0) + FOOT;
    const col = ends.indexOf(Math.min(...ends)), y = ends[col];
    ends[col] += h + GAP;
    return { card, col, y, h, lines };
  });
  return { placed, height: Math.ceil(Math.max(...ends) - GAP + PAD) };
}
/** As much of a name as fits, with its cut marked. */
export function fitted(text: string, room: number, width: (t: string) => number): string {
  if (width(text) <= room) return text;
  let n = text.length;
  while (n > 1 && width(`${text.slice(0, n).trimEnd()}…`) > room) n--;
  return `${text.slice(0, n).trimEnd()}…`;
}
function wrap(text: string, room: number, width: (t: string) => number): string[] {
  const out: string[] = [];
  let line = "";
  for (const w of text.split(" ")) {
    const next = line ? `${line} ${w}` : w;
    if (line && width(next) > room) { out.push(line); line = w; } else line = next;
  }
  return [...out, line];
}

export async function drawPicture(p: Picture, scale = 2): Promise<Blob | null> {
  // The app's own font, which a canvas only has once it's loaded.
  await Promise.all([400, 500, 600].map((w) => document.fonts?.load(`${w} 14px "IBM Plex Sans Variable"`).catch(() => [])));
  const canvas = document.createElement("canvas"), c = canvas.getContext("2d");
  if (!c) return null;
  const font = (weight: number, px: number) => { c.font = `${weight} ${px}px ${FONT}`; };
  const { placed, height } = placeCards(p.cards, (t, bold) => { font(bold ? 500 : 400, 13); return c.measureText(t).width; });
  canvas.width = W * scale; canvas.height = height * scale;
  c.scale(scale, scale);
  c.fillStyle = INK.ground; c.fillRect(0, 0, W, height);
  c.textBaseline = "alphabetic";
  const text = (t: string, x: number, y: number, ink: string, align: CanvasTextAlign = "left") => { c.fillStyle = ink; c.textAlign = align; c.fillText(t, x, y); };
  font(500, 12); text(p.kind, PAD, 40, INK.quiet);
  font(600, 30); text(fitted(p.name, W - 2 * PAD - STAMP, (t) => c.measureText(t).width), PAD, 74, INK.text);
  font(600, 13); text(p.by, W - PAD, 52, INK.brand, "right");
  font(400, 12); text(p.when, W - PAD, 72, INK.quiet, "right");
  for (const { card, col, y, h, lines } of placed) {
    const x = PAD + col * (COL + GAP), right = x + COL - IN;
    c.fillStyle = INK.card; c.beginPath(); c.roundRect(x, y, COL, h, 18); c.fill();
    font(600, 14); text(card.title, x + IN, y + 26, INK.text);
    if (card.of) { const from = c.measureText(card.title).width + 8; font(400, 12); text(fitted(card.of, COL - 2 * IN - from, (t) => c.measureText(t).width), right, y + 26, INK.quiet, "right"); }
    let at = y + HEAD;
    card.rows.forEach(([name], i) => {
      if (i) { c.fillStyle = INK.rule; c.fillRect(x + IN, at, COL - 2 * IN, 1); }
      font(400, 13); text(name, x + IN, at + 18, INK.second);
      font(500, 13); lines[i].forEach((l, k) => text(l, right, at + 18 + k * 18, INK.text, "right"));
      at += ROW + (lines[i].length - 1) * 18;
    });
  }
  return new Promise((ok) => canvas.toBlob(ok, "image/png"));
}

/** Saves the picture where downloads go. False where it couldn't be drawn. */
export async function savePicture(p: Picture, file: string): Promise<boolean> {
  const blob = await drawPicture(p).catch(() => null);
  if (!blob) return false;
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = `${file.replace(/[^\w.-]+/g, "-").replace(/^-|-$/g, "")}.png`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}
