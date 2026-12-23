// Opening Storage's lines in tests: a drive's, or one of the ways to make room, as a person presses it.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

/** The lines of a list on Storage: "Drives", or "Ways to make room". */
export const linesOf = async (list: "Drives" | "Ways to make room") =>
  within(await screen.findByRole("list", { name: list }, { timeout: 10_000 })).queryAllByRole("button");

/** Presses the line that has this name and gives its sheet, once it's open. */
export async function openSheet(name: string | RegExp, list: "Drives" | "Ways to make room" = "Drives") {
  const has = (b: HTMLElement) => { const t = b.querySelector(".st-name")!.textContent!; return typeof name === "string" ? t.includes(name) : name.test(t); };
  let line: HTMLElement | undefined;
  await waitFor(async () => { line = (await linesOf(list)).find(has); if (!line) throw new Error(`no line for ${name}`); }, { timeout: 10_000 });
  fireEvent.click(line!);
  return within(await screen.findByRole("dialog"));
}

/** Closes the sheet that's open. */
export const closeSheet = () => fireEvent.click(within(screen.getByRole("dialog")).getAllByRole("button", { name: "Close" })[0]);

/** Every drive's name on the page, in order. */
export const driveNames = async () => (await linesOf("Drives")).map((b) => b.querySelector(".st-name")!.textContent!.trim());

/** A list of names and values, as a person reads it. */
export const factsOf = (sheet: ReturnType<typeof within>, name: string | RegExp) =>
  [...sheet.getByLabelText(name, { selector: "dl" }).querySelectorAll("dt")].map((dt) => `${dt.textContent}: ${dt.nextElementSibling!.querySelector(".n")!.textContent}`);
