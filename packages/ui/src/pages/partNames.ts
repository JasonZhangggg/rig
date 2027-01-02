/** Names Rig gives a part it can't name, which add nothing beside the kind of part ("Power supply" under "Power supply"). */
const PLACEHOLDER = /^(Your case|Power supply|Fans|Case fans|Laptop fans|Battery)$/;

export const isPlaceholderName = (name: string) => PLACEHOLDER.test(name);

const ORDER = ["cpu", "gpu", "ram", "ssd", "motherboard", "board", "fans", "psu", "battery", "case", "chassis"];
/** The PC's parts in the order people ask about them, the same in the list and in the row over a part's page. */
export const inOrder = <T>(parts: Record<string, T>): [string, T][] => {
  const at = (id: string) => (ORDER.indexOf(id) + 1 || ORDER.length + 1);
  return Object.entries(parts).sort(([a], [b]) => at(a) - at(b));
};
/** What a part is called in the row over its page, a word or two: "Processor" of "Processor and cooler". */
export const shortType = (id: string, type: string) => (id === "fans" ? "Fans" : type.replace(/ and cooler$/, ""));

/** Where a part's readings are on Performance: "performance/cpu", a drive by its disk number. */
export const performanceOf = (id: string, disk?: number | string) => `performance/${id === "ssd" && disk !== undefined ? `drive-${disk}` : id === "board" ? "motherboard" : id}`;
