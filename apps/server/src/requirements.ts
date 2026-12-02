// Looking up a game's requirements: the name the person typed, the cache key, and how long a lookup is kept. The lookup
// itself is in @rig/ai.

/** Found requirements are read again after this long, since games change them. */
export const REQUIREMENTS_DAYS = 30;
/** Rig looks again for a game it couldn't find after this long. */
export const REQUIREMENTS_MISS_DAYS = 7;
const MAX_NAME = 100;

/** The name as typed, checked: plain text of a sensible length. */
export function checkGame(raw: unknown): string | { game: string } {
  const game = typeof raw === "object" && raw && typeof (raw as { game?: unknown }).game === "string" ? (raw as { game: string }).game.replace(/\s+/g, " ").trim() : "";
  if (game.length < 2 || game.length > MAX_NAME) return "Type the game's name.";
  if (/[\u0000-\u001f<>]/.test(game)) return "Type the game's name as plain text.";
  return { game };
}

/** The cache key: the name in lower case with only letters and digits, so "Counter-Strike 2" and "counter strike 2" share one. */
export const gameKey = (game: string) => game.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
