/** What a card made after Rig read outside text says over the change. */
export const outsideNotice = (_read?: unknown, about: "change" | "plan" = "change"): string =>
  `This was suggested after reading outside text, like a web page. ${about === "plan" ? "Check each step is what you asked for." : "Check it's what you asked for."}`;
