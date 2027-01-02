// Whether the board's volts are what they should be, in a few words.

/** ATX holds the power supply's rails to 5%, and a coin cell under 2.8 V is due (readings/motherboard.json). A reading further off than a PC would run with is a misread, not a warning. */
export const RAILS: Record<string, [number, number]> = { "motherboard.volt.12": [11.4, 12.6], "motherboard.volt.5": [4.75, 5.25], "motherboard.volt.33": [3.14, 3.47] };
export function railWords(id: string, v: number): string | null {
  if (id === "motherboard.volt.battery") return v < 2.8 && v > 1.5 ? "Low, needs a new CR2032" : null;
  const r = RAILS[id];
  if (!r || (v >= r[0] && v <= r[1]) || v < r[0] * 0.9 || v > r[1] * 1.1) return null;
  return v < r[0] ? `Under ${r[0]} V` : `Over ${r[1]} V`;
}
