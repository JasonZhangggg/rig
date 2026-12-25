// Opening Storage's lines in tests: a drive's, or one of the ways to make room, as a person presses it.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

/** The buttons of the drives' table on Storage, or of "Ways to make room". */
export const linesOf = async (list: "Drives" | "Ways to make room") =>
  within(await screen.findByRole(list === "Drives" ? "table" : "list", { name: list }, { timeout: 10_000 })).queryAllByRole("button");
/** A drive's whole line: its button, and each figure by its column's name. */
export const cellsOf = (line: HTMLElement) => Object.fromEntries([...line.closest("tr")!.querySelectorAll<HTMLElement>("td")].map((td) => [td.dataset.col!, td]));
/** What's said under its name. */
export const saidOf = (line: HTMLElement) => line.closest("th")!.querySelector(".st-state")?.textContent ?? null;

/** The name a line leads with: a drive's, or a way to make room. */
export const nameOf = (line: HTMLElement) => (line.getAttribute("aria-label") ?? line.querySelector("b")!.textContent!).trim();

/** Presses the line that has this name: a drive's shows all of it under the table, a way to make room opens its sheet. */
export async function press(name: string | RegExp, list: "Drives" | "Ways to make room" = "Drives") {
  let line: HTMLElement | undefined;
  await waitFor(async () => { line = (await linesOf(list)).find((b) => (typeof name === "string" ? nameOf(b).includes(name) : name.test(nameOf(b)))); if (!line) throw new Error(`no line for ${name}`); }, { timeout: 10_000 });
  fireEvent.click(line!);
}

/** The sheet of a drive's space and upkeep (an Optane module's own), or of a way to make room, once it's open. */
export async function openSheet(name: string | RegExp, list: "Drives" | "Ways to make room" = "Drives") {
  await press(name, list);
  if (list === "Drives" && !screen.queryByRole("dialog")) fireEvent.click(await screen.findByRole("button", { name: /^(What you can do with it|What fills it|Check and tidy)/ }));
  return within(await screen.findByRole("dialog"));
}

/** Closes the sheet that's open. */
export const closeSheet = () => fireEvent.click(within(screen.getByRole("dialog")).getAllByRole("button", { name: "Close" })[0]);

/** Every drive's name on the page, in order. */
export const driveNames = async () => (await linesOf("Drives")).map(nameOf);

/** A list of names and values, as a person reads it. */
export const factsOf = (sheet: ReturnType<typeof within>, name: string | RegExp) =>
  [...sheet.getByLabelText(name, { selector: "dl" }).querySelectorAll("dt")].map((dt) => `${dt.textContent}: ${dt.nextElementSibling!.querySelector(".n")!.textContent}`);
