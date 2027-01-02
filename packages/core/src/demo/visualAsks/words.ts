/** "Wednesday, December 30", for an answer's own words. */
export const dayText = (t: number) => new Date(t).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
