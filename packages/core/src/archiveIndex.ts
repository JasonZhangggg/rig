// The Internet Archive's index of the files it has saved from a maker's manual folder. MSI and Gigabyte name some
// manuals in ways Rig can't work out from the model (B760MMORTAR_WIFI_MAXWIFI.pdf, mb_manual_b650m-series_1103_e.pdf),
// and some have gone from the maker's host since. The index lists the real names, so Rig picks the board's file from
// it, asks the maker's host for that file first, and takes the Archive's copy of it when the maker's host has it no more.
// Its server side is probeSavedManual in apps/server/src/manuals.ts.

import { isDownloadAddress, mainDownloadAddress } from "./makerPages";
import { SAVED_HOST, makerId } from "./makers";

/** A file the Archive saved: the address it was saved from, made https, and when (yyyymmddhhmmss). */
export interface SavedFile { original: string; timestamp: string }

/** The most lines Rig reads from one answer of the index. */
export const SAVED_INDEX_LIMIT = 5000;

const slugOf = (model: string) => model.replace(/\s+/g, " ").trim().replace(/^gigabyte\s+/i, "").replace(/\(\s*rev[^)]*\)/gi, " ")
  .toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

const indexQuery = (prefix: string) => `https://${SAVED_HOST}/cdx/search/cdx?url=${encodeURIComponent(prefix)}&matchType=prefix`
  + `&fl=original,timestamp&filter=statuscode:200&collapse=urlkey&limit=${SAVED_INDEX_LIMIT}`;
// download.msi.com only redirects to download-2.msi.com, and its index answers held nothing the other's didn't.
const MSI_FOLDER = "download-2.msi.com/archive/mnu_exe/mb/";
// Only download.gigabyte.com's FileList: the index's answers for download1.gigabyte.com/Files/ were always empty.
const gigabyteFolder = (chip: string) => `download.gigabyte.com/FileList/Manual/mb_manual_${chip}`;

/**
 * The starts of the names MSI gives a board's manual in its folder: the line and the chipset run together
 * (MAG Z790 TOMAHAWK WIFI is MAGZ790..., PRO B550M-VC WIFI is PROB550M...), and the chipset alone, since some files
 * leave the line out (the MAG B760M MORTAR WIFI is B760MMORTAR_WIFI_MAXWIFI.pdf). The whole folder holds thousands of
 * files, and the index often gives up on it.
 */
function msiStems(model: string): string[] {
  const words = model.replace(/\s+/g, " ").trim().replace(/^msi\s+/i, "").replace(/\s*\(\s*MS-[0-9A-Z]{4,5}\s*\)\s*$/i, "").split(" ");
  const lead = (w: string | undefined) => /^[A-Za-z0-9]*/.exec(w ?? "")![0].toUpperCase();
  const stems = /^(MAG|MPG|MEG|PRO)$/i.test(words[0] ?? "") && words[1] ? [words[0].toUpperCase() + lead(words[1]), lead(words[1])] : [lead(words[0])];
  return stems.filter((s) => s.length >= 4);
}

/**
 * The parts of a maker's manual folder whose saved files Rig reads for a board, as the index's own addresses: for MSI
 * the names that start like the board's (and its code's, when Rig knows it), and for Gigabyte the names that start with the board's
 * chipset (mb_manual_b650...), since each folder holds thousands.
 */
export function savedIndexQueries(maker: string, model: string, code?: string): string[] {
  const id = makerId(maker);
  let prefixes: string[] = [];
  if (id === "msi") {
    prefixes = msiStems(model).map((stem) => `${MSI_FOLDER}${stem}`);
    // An older board's manual is named for its code (MS-7B48 is E7B48v1.1.pdf).
    const c = code && /^MS-([0-9A-Z]{4,5})$/i.exec(code.trim());
    if (c) prefixes.push(`${MSI_FOLDER}E${c[1].toUpperCase()}`);
  } else if (id === "gigabyte") {
    // The chipset's number alone (x570s and x570 boards share mb_manual_x570), so every board reads one kept answer.
    const chip = /^([a-z]?\d{3,4})[a-z]*$/.exec(slugOf(model).split("-")[0])?.[1];
    if (chip) prefixes = [gigabyteFolder(chip)];
  }
  return prefixes.map(indexQuery);
}

/** Days Rig reads its own copy of an index answer before it asks the Archive again during a search. */
export const SAVED_INDEX_FRESH_DAYS = 14;
/** Days after which the hourly job asks the Archive again, so a search finds a fresh copy. */
export const SAVED_INDEX_REFRESH_DAYS = 7;

/** Gigabyte's board chipsets, so the hourly job keeps a copy of each one's part of the folder before anyone asks. */
export const GIGABYTE_CHIPSETS = [
  "a320", "a520", "a620", "b250", "b360", "b365", "b450", "b460", "b550", "b560", "b650", "b660", "b760", "b840", "b850",
  "h310", "h370", "h410", "h470", "h510", "h570", "h610", "h670", "h770", "h810", "w480", "w680", "w790",
  "x370", "x399", "x470", "x570", "x670", "x870", "x299", "z370", "z390", "z490", "z590", "z690", "z790", "z890",
] as const;

/**
 * Every index answer the hourly job keeps a copy of, with the maker whose files it lists: Gigabyte's, one a chipset.
 * MSI's part of the folder follows each board's name, so a search reads it the first time and keeps it.
 */
export function savedIndexWarmQueries(): { maker: string; query: string }[] {
  return GIGABYTE_CHIPSETS.map((c) => ({ maker: "Gigabyte", query: indexQuery(gigabyteFolder(c)) }));
}

/** The index's lines ("original timestamp"), each made https and kept only if it's in the maker's manual folder. */
export function parseSavedIndex(maker: string, text: string): SavedFile[] {
  const files: SavedFile[] = [];
  for (const line of text.split(/\r?\n/)) {
    const [raw, timestamp] = line.trim().split(/\s+/);
    if (!raw || !/^\d{14}$/.test(timestamp ?? "")) continue;
    let u: URL;
    try { u = new URL(raw); } catch { continue; }
    if (u.protocol !== "http:" && u.protocol !== "https:") continue;
    if (u.port && u.port !== "80" && u.port !== "443") continue;
    u.protocol = "https:";
    u.port = "";
    u.hash = "";
    if (u.search) continue;
    const original = mainDownloadAddress(maker, u.href);
    if (isDownloadAddress(maker, original)) files.push({ original, timestamp });
  }
  return files;
}

const nameOf = (f: SavedFile) => decodeURIComponent(f.original.slice(f.original.lastIndexOf("/") + 1));
const alnum = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
const OTHER_LANGUAGE = /_(chinese|japanese|korean|cht|chs|jp|kr|sc|tc)(_|\.pdf$)/i;

/** How well an MSI file fits the board: 3 its whole name or its code's manual, 2 one of the boards a shared file covers. */
function msiScore(file: string, model: string, code?: string): number {
  if (OTHER_LANGUAGE.test(file)) return 0;
  const base = file.replace(/\.pdf$/i, "").replace(/_(English|ENG|EN)(_.*)?$/i, "");
  const c = code && /^MS-([0-9A-Z]{4,5})$/i.exec(code.trim());
  if (c && new RegExp(`^E${c[1]}(v[\\d.]+)?$`, "i").test(base)) return 3;
  const plain = model.replace(/\s+/g, " ").trim().replace(/^msi\s+/i, "").replace(/\s*\(\s*MS-[0-9A-Z]{4,5}\s*\)\s*$/i, "");
  const full = alnum(plain);
  if (!full) return 0;
  const keys = new Set([full, alnum(plain.replace(/^(MAG|MPG|MEG|PRO)\s+/i, ""))]);
  if (alnum(base) === full) return 3;
  // One file for several boards: B760MMORTAR_WIFI_MAXWIFI.pdf is the B760M MORTAR, B760M MORTAR WIFI and MAX WIFI.
  const tokens = base.split("_").filter(Boolean);
  const head = alnum(tokens[0] ?? "");
  const forms = [alnum(base), head, ...tokens.slice(1).map((t) => head + alnum(t))];
  return forms.some((f) => keys.has(f)) ? 2 : 0;
}

const gbShort = (s: string) => s.replace(/wifi7/g, "wf7").replace(/wifi/g, "wf").replace(/gaming-x/g, "gx").replace(/aorus-elite/g, "a-elite");
const inSeries = (series: string, slug: string) => slug === series || slug.startsWith(`${series}-`);

/**
 * How well a Gigabyte file fits the board, English only: 4 its own name, 3 the name Gigabyte shortens (wifi7 to wf7,
 * aorus-elite to a-elite), 2 the series it's in (mb_manual_b650m-series_..., mb_manual_b760-gx-series_... for the
 * B760 GAMING X AX, mb_manual_z890-a-elite-wf7-series_... for the Z890 AORUS ELITE WIFI7), 1 one of the boards a
 * shared file names (mb_manual_h610m-s2h_h_s2_v3_ddr4_1001_e.pdf also covers the H610M H and S2) or the board's
 * Wi-Fi twin (mb_manual_b660m-ds3h-ax-ddr4_... also covers the B660M DS3H DDR4), and last, 0.5, a V2 board's file,
 * which may share the manual (mb_manual_x670-aorus-elite-ax-v2_... also covers the X670 AORUS ELITE AX). Each of
 * these was read on the manual's own cover.
 */
function gigabyteScore(file: string, model: string): number {
  const m = /^mb_manual_(.+)\.pdf$/i.exec(file);
  if (!m) return 0;
  const tokens = m[1].toLowerCase().split("_");
  if (!tokens.includes("e")) return 0;
  const slug = slugOf(model);
  const first = tokens[0];
  if (!slug) return 0;
  if (first === slug) return 4;
  if (gbShort(first) === gbShort(slug)) return 3;
  const series = /^(.+)-series$/.exec(first)?.[1];
  if (series && (inSeries(series, slug) || inSeries(gbShort(series), gbShort(slug)))) return 2;
  const chip = first.split("-")[0];
  const extra = tokens.slice(1).filter((t) => !/^(\d+|e|n|c|sc|tc|j|k)$/.test(t));
  for (let i = 0; i < extra.length; i++) {
    if (`${chip}-${extra[i]}` === slug || `${chip}-${extra.slice(i).join("-")}` === slug) return 1;
  }
  const words = first.split("-");
  const ax = words.indexOf("ax");
  if (ax > 0 && !slug.split("-").includes("ax") && [...words.slice(0, ax), ...words.slice(ax + 1)].join("-") === slug) return 1;
  if (first === `${slug}-v2`) return 0.5;
  return 0;
}

/**
 * The manual's version in its name, so a board's newest manual wins: Gigabyte's revision and version (1.1 version 02 is
 * 1102), MSI's version after a board code (E7B48v1.1.pdf).
 */
function revisionOf(id: string, file: string): number {
  if (id === "gigabyte") return Number(/_(\d{4})(_|\.pdf$)/i.exec(file)?.[1] ?? 0);
  const v = /v(\d+)\.(\d+)\.pdf$/i.exec(file);
  return v ? Number(v[1]) * 100 + Number(v[2]) : 0;
}

/** The saved file most likely the board's English manual: best fit, then the newest revision, then the latest copy. */
export function pickSavedManual(maker: string, model: string, code: string | undefined, files: readonly SavedFile[]): SavedFile | null {
  const id = makerId(maker);
  let best: { f: SavedFile; score: number; rev: number } | null = null;
  for (const f of files) {
    const name = nameOf(f);
    const score = id === "msi" ? msiScore(name, model, code) : id === "gigabyte" ? gigabyteScore(name, model) : 0;
    if (!score) continue;
    const rev = revisionOf(id, name);
    if (!best || score > best.score || (score === best.score && (rev > best.rev || (rev === best.rev && f.timestamp > best.f.timestamp)))) {
      best = { f, score, rev };
    }
  }
  return best?.f ?? null;
}

/** The address of the Archive's copy of the file itself, as the maker served it. */
export const savedCopy = (f: SavedFile) => `https://${SAVED_HOST}/web/${f.timestamp}id_/${f.original}`;
