// One plain key for a processor's or a graphics card's name, however Windows, the chip itself or a list writes it.
// tools/part-data/build.mjs uses the same two functions, so a table's name and a PC's name meet on the same key.

/** "Intel(R) Core(TM) i7-9700 CPU @ 3.00GHz" and "Core i7-9700" both give "core i7-9700". */
export function cpuKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\((r|tm|c)\)|[®™]/g, " ")
    .replace(/@.*$/, " ")
    .replace(/\s(with|w\/)\s.*$/, " ")
    .replace(/\b\d+(st|nd|rd|th) gen\b/g, " ")
    .replace(/\b(\d+|dual|quad|six|eight|twelve|sixteen)-cores?\b/g, " ")
    .replace(/\b(intel|amd|genuine|cpu|apu|processor|gold|silver|pro|radeon graphics)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "NVIDIA GeForce RTX 3070 Laptop GPU" and "RTX 3070 Mobile" both give "rtx 3070 laptop". */
export function gpuKey(name: string): string {
  const n = name
    .toLowerCase()
    .replace(/\((r|tm|c)\)|[®™]/g, " ")
    .replace(/\bmax-q\b.*$/, " max-q")
    .replace(/\s(with|w\/)\s(?!.*max-q).*$/, " ");
  const laptop = /\b(laptop|mobile|notebook)\b/.test(n);
  const maxQ = /max-q/.test(n);
  const key = n
    .replace(/\b(nvidia|geforce|amd|ati|intel|radeon|graphics|gpu|series|laptop|mobile|notebook|with|design|oem|max-q)\b/g, " ")
    .replace(/(\d+) ?gb\b/g, "$1gb")
    .replace(/[()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return key + (maxQ ? " max-q" : laptop ? " laptop" : "");
}
