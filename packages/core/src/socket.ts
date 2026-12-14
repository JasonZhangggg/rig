// Which processor socket a desktop has, from what Windows names: the processor ("Intel(R) Core(TM) i7-9700 CPU @
// 3.00GHz", "AMD Ryzen 5 5600X 6-Core Processor") and, when that doesn't say, the board's chipset in its product name
// ("Z370-A PRO (MS-7B48)", "ROG STRIX B550-F GAMING"). Undefined when neither says, and for chips soldered to the
// board (laptop and mini PC parts), which have no socket to upgrade.

// Intel Core desktop generations, by the model's leading digits. The high-end desktop parts of the same numbers
// (i7-5820K, i9-9900X) sit on other sockets and are listed apart.
const intelGen: Record<number, string> = {
  2: "LGA1155", 3: "LGA1155", 4: "LGA1150", 5: "LGA1150", 6: "LGA1151", 7: "LGA1151", 8: "LGA1151", 9: "LGA1151",
  10: "LGA1200", 11: "LGA1200", 12: "LGA1700", 13: "LGA1700", 14: "LGA1700",
};
const intelHedt: [RegExp, string, boolean][] = [
  [/^3[89]\d\d$/, "LGA2011", false], [/^4[89]\d\d$/, "LGA2011", false], [/^5[89]\d\d$/, "LGA2011-3", false], [/^6[89]\d\d$/, "LGA2011-3", false],
  [/^7[6-9]\d\d$/, "LGA2066", true], [/^9[89]\d\d$/, "LGA2066", true], [/^109\d\d$/, "LGA2066", true],
];
// Letters after a desktop model number. Others (U, H, HK, HX, Y, G7, R) are chips soldered to the board.
const intelDesktop = /^(|K|F|KF|KS|T|S|P|X|XE|C|E|TE)$/;
// AMD's laptop and mini PC letters: soldered too.
const amdMobile = /^(U|H|HS|HX|HN)$/;

/** The socket the processor's name gives, null for a chip soldered to the board, undefined when the name doesn't say. */
function fromCpu(cpu: string): string | null | undefined {
  const ultra = cpu.match(/Ultra [579] (\d)(\d\d)([A-Z]*)/i);
  if (ultra) return ultra[1] === "2" && /^(|K|F|KF|T)$/i.test(ultra[3]) ? "LGA1851" : null;
  const core = cpu.match(/\bi[3579]-(\d{4,5})([A-Z]*\d?)/i);
  if (core) {
    const [, num, suffix] = core;
    if (!intelDesktop.test(suffix.toUpperCase())) return null;
    const hedt = intelHedt.find(([r, , needsX]) => r.test(num) && (!needsX || /X/i.test(suffix)));
    if (hedt) return hedt[1];
    return intelGen[Number(num.length === 5 ? num.slice(0, 2) : num[0])];
  }
  const ryzen = cpu.match(/Ryzen [3579] (?:PRO )?(\d)(\d{3})([A-Z]*\d*[A-Z]*)/i);
  if (ryzen) {
    if (amdMobile.test(ryzen[3].toUpperCase())) return null;
    const series = Number(ryzen[1]);
    return series >= 7 ? "AM5" : series >= 1 ? "AM4" : undefined;
  }
  if (/\bFX(?:\(tm\))?-\d{4}/i.test(cpu)) return "AM3+";
  return undefined;
}

// The chipset in a board's product name, and the socket every board with it has.
const chipsets: [string[], string][] = [
  [["H61", "B65", "H67", "P67", "Z68", "Q65", "Q67", "B75", "H77", "Z75", "Z77", "Q75", "Q77"], "LGA1155"],
  [["H81", "B85", "H87", "Z87", "Q85", "Q87", "H97", "Z97"], "LGA1150"],
  [["H110", "B150", "H170", "Z170", "Q150", "Q170", "B250", "H270", "Z270", "Q250", "Q270", "H310", "B360", "B365", "H370", "Z370", "Z390", "Q370"], "LGA1151"],
  [["H410", "B460", "H470", "Z490", "Q470", "W480", "H510", "B560", "H570", "Z590", "Q570", "W580"], "LGA1200"],
  [["H610", "B660", "H670", "Z690", "Q670", "W680", "B760", "H770", "Z790"], "LGA1700"],
  [["H810", "B860", "Z890", "W880"], "LGA1851"],
  [["X79"], "LGA2011"], [["X99"], "LGA2011-3"], [["X299"], "LGA2066"],
  [["A320", "B350", "X370", "B450", "X470", "A520", "B550", "X570"], "AM4"],
  [["A620", "B650", "X670", "B840", "B850", "X870"], "AM5"],
];
const socketOfChipset = new Map(chipsets.flatMap(([names, s]) => names.map((n) => [n, s] as const)));

function fromBoard(product: string): string | undefined {
  // A chipset stands alone or ends in a letter or two ("B550M", "X570S", "B650E"), never inside a longer code.
  for (const m of product.toUpperCase().matchAll(/(?<![A-Z0-9])([ABHQWXZ]\d{2,3})[EMS]{0,2}(?![A-Z0-9])/g)) {
    const s = socketOfChipset.get(m[1]);
    if (s) return s;
  }
  return undefined;
}

/** The socket a desktop's processor sits in, or undefined when Rig can't tell or the processor is soldered on. */
export function socketOf(cpu: string, boardProduct: string, laptop: boolean): string | undefined {
  if (laptop) return undefined;
  const s = fromCpu(cpu);
  return s === null ? undefined : s ?? fromBoard(boardProduct);
}
