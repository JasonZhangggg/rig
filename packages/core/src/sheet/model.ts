// A part's full sheet: every fact and version the tools PC builders trust show (GPU-Z, CPU-Z, HWiNFO, CrystalDiskInfo).
// One table per part, fields/<part>.json, says what the facts are, and is shared with the helper, which reads them
// (helper/RigHelper/PartFacts.cs). A fact the helper lists is always answered: with its value, or with why there is none,
// so nothing goes missing without a word.

export type SheetPart = "gpu" | "cpu" | "ram" | "motherboard" | "ssd" | "display" | "battery" | "network" | "audio" | "psu" | "fans" | "windows";

/**
 * Why a fact has no value. unsupported: this part doesn't have it, or doesn't report it. admin: Rig needs admin rights.
 * pawnio: it's read through the sensor driver, which isn't in. driver: the maker's own driver isn't in, or is too old.
 * asleep: the part is resting. failed: it was asked and didn't answer. nofigure: nobody publishes it for this model.
 * here: kept on the PC itself (a serial number, a long list). old: this PC's helper is from before the fact.
 */
export type Why = "unsupported" | "admin" | "pawnio" | "driver" | "asleep" | "failed" | "nofigure" | "here" | "old";
export interface NoValue { why: Why; /** The reason in the part's own terms, when there is more to say than the usual words. */ say?: string }
export interface FactTable { cols: string[]; rows: (string | number | null)[][] }
export type FactValue = string | number | boolean | string[] | FactTable;

/** What the helper answered for one unit: a graphics chip, a memory stick, a drive. */
export interface UnitFacts {
  part: SheetPart;
  /** Tells units of the same part apart and stays the same between reads: a device id, a slot, a disk number. */
  id: string;
  name: string;
  /** The unit the part's page is about, when there are several: the graphics card rather than the built-in chip, the drive Windows starts from. */
  main?: boolean;
  /** Which sort of unit it is, where one part has several with facts of their own: "all" memory or a "stick", a "nvme" or "sata" drive. */
  kind?: string;
  facts: Record<string, FactValue | NoValue>;
}

/** The helper's reply. `reading`: some parts are still being read, so ask again soon. */
export interface PartFactsReply { reading: boolean; at: number; units: UnitFacts[] }

/** How a value is written. Numbers come in the unit named here. */
export type FactFormat = "text" | "count" | "hz" | "mhz" | "mts" | "bytes" | "mb" | "gb" | "gbps" | "watts" | "volts" | "celsius" | "percent" | "nm" | "mm2" | "millions" | "ms" | "ns" | "hours" | "rpm" | "yesno" | "onoff" | "date" | "list" | "table";

/** pc: the helper reads it. list: the published figure for the model (partData.ts). sum: Rig works it out from other facts. Tried in order. */
export type FactFrom = "pc" | "list" | "sum";

/**
 * What a value is, whoever says it. now: how this PC is at the moment. own: what the part or its firmware says it is.
 * sum: worked out from those. The rest are not this PC's fact now, and never drawn as one: limit is the most, the least
 * or the rated figure; model is published for the model; guess can be wrong, as can all that's worked out from a guess.
 */
export type FactKind = "now" | "own" | "sum" | "limit" | "model" | "guess";

export interface FieldDef {
  id: string;
  label: string;
  as?: FactFormat;
  from: FactFrom[];
  is: FactKind;
  /** Where the published figure is from, in place of "looked up". */
  source?: string;
  /** What it means for someone who hasn't met it, in a sentence. */
  what?: string;
  /** Kept on this PC: a serial number, or a list too long to send with every upload. */
  here?: "serial" | "long";
}
export interface FieldGroup {
  id: string;
  title: string;
  /** Behind a press: fine for the few who want it, too much for the page. */
  deep?: boolean;
  /** Only for these kinds of unit (UnitFacts.kind). Elsewhere the group isn't listed at all: a SATA drive has no NVMe power states. */
  only?: string[];
  fields: FieldDef[];
}
export interface PartFields { part: SheetPart; groups: FieldGroup[] }

/** One row of a sheet, ready to draw. */
export interface SheetRow {
  id: string;
  label: string;
  /** The value in words. Missing when there is none: `why` says so. */
  text?: string;
  value?: FactValue;
  why?: Why;
  /** Why there's no value, in words. */
  say?: string;
  from: FactFrom;
  is: FactKind;
  /** Said beside a value that isn't read from this PC: "looked up", "likely". */
  said?: string;
  what?: string;
  serial?: boolean;
}
export interface SheetGroup { id: string; title: string; deep?: boolean; rows: SheetRow[] }
export interface Sheet { part: SheetPart; id: string; name: string; main?: boolean; groups: SheetGroup[] }

export const isNoValue = (v: unknown): v is NoValue => typeof v === "object" && v !== null && !Array.isArray(v) && "why" in v;
export const isTable = (v: unknown): v is FactTable => typeof v === "object" && v !== null && "cols" in v && "rows" in v;
