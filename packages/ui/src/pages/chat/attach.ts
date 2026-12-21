// Reads a picture or a file the person handed Ask (pasted, dropped or picked in the app's own file dialog) once, into an
// attachment the question carries. A big picture is made smaller first: the model sees no more detail than
// ATTACH_LIMITS.imageSide, and a chat kept on the device stays small.

import { ATTACH_LIMITS, attachKind, attachProblem, keepText, shortName, type Attachment } from "@rig/core";

const unreadable = (name: string) => `Rig couldn't read ${shortName(name)}. Try a PNG or JPEG screenshot, or a text file.`;

/** A file's bytes or text through FileReader, which every web view has. */
const readAs = <T extends "text" | "bytes">(blob: Blob, as: T): Promise<T extends "text" ? string : Uint8Array> => new Promise((ok, fail) => {
  const r = new FileReader();
  r.onload = () => ok((as === "text" ? r.result : new Uint8Array(r.result as ArrayBuffer)) as T extends "text" ? string : Uint8Array);
  r.onerror = () => fail(r.error);
  if (as === "text") r.readAsText(blob); else r.readAsArrayBuffer(blob);
});

function base64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

/** A picture redrawn at most `side` pixels on its longer side, as a JPEG (a PNG stays a PNG when that keeps it small enough). */
async function redraw(file: File): Promise<{ blob: Blob; width: number; height: number } | null> {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return null;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, ATTACH_LIMITS.imageSide / Math.max(bmp.width, bmp.height));
    const width = Math.max(1, Math.round(bmp.width * scale)), height = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const g = canvas.getContext("2d");
    if (!g) return null;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, width, height);
    g.drawImage(bmp, 0, 0, width, height);
    bmp.close?.();
    const as = (type: string, q?: number) => new Promise<Blob | null>((ok) => canvas.toBlob(ok, type, q));
    // A screenshot keeps its sharp text as a PNG when it fits; anything else, or one too big, goes as a JPEG.
    const png = file.type === "image/png" ? await as("image/png") : null;
    const blob = png && png.size <= ATTACH_LIMITS.keptImageBytes ? png : await as("image/jpeg", 0.86);
    return blob ? { blob, width, height } : null;
  } catch {
    return null;
  }
}

/** The attachment for a file, or why Rig can't take it, in plain words. */
export async function readAttachment(file: File): Promise<Attachment | string> {
  const problem = attachProblem(file.name, file.type, file.size);
  if (problem) return problem;
  const name = shortName(file.name || (file.type.startsWith("image/") ? "Pasted picture.png" : "file.txt"), 120);
  try {
    if (attachKind(file.name, file.type) === "text") {
      const kept = keepText(await readAs(file, "text"));
      return { name, kind: "text", type: "text/plain", size: file.size, data: kept.text, ...(kept.cut ? { cut: true as const } : {}) };
    }
    const drawn = await redraw(file);
    if (drawn && (drawn.blob.type === "image/png" || drawn.blob.type === "image/jpeg") && drawn.blob.size <= ATTACH_LIMITS.keptImageBytes) {
      const data = base64(await readAs(drawn.blob, "bytes"));
      return { name, kind: "image", type: drawn.blob.type, size: file.size, data, width: drawn.width, height: drawn.height };
    }
    // Where the picture can't be redrawn, a PNG or JPEG small enough goes as it is.
    if ((file.type === "image/png" || file.type === "image/jpeg") && file.size <= ATTACH_LIMITS.keptImageBytes) {
      return { name, kind: "image", type: file.type, size: file.size, data: base64(await readAs(file, "bytes")) };
    }
    return unreadable(file.name);
  } catch {
    return unreadable(file.name);
  }
}

/** A picture's address for its thumbnail. */
export const pictureUrl = (a: Pick<Attachment, "type" | "data">) => `data:${a.type};base64,${a.data}`;
