/** A clock or a transfer rate with a comma in it, which PC tools never write: "2,933 MT/s". Its unit may stand apart, in a smaller type. */
export const COMMA_CLOCK = /\d,\d{3}(?:\.\d+)?\s*(?:MHz|MT\/s|megahertz)/i;
