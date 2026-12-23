import { fireEvent, screen, within } from "@testing-library/react";

/** The Safety tab's list of what to do. */
export const todoRows = async () => within(await screen.findByRole("list", { name: "What to do" }, { timeout: 4000 })).getAllByRole("listitem");
/** A row's title, on that list. */
export const titleOf = (row: HTMLElement) => row.querySelector("b")?.textContent;
/** The tile of one thing the tab checks, once the tiles are on screen. */
export const tile = async (label: string) => within(await screen.findByRole("list", { name: "Everything Rig checks" }, { timeout: 4000 })).getByRole("button", { name: new RegExp(`^${label}`) });
/** Presses a tile and gives its sheet. */
export async function openSheet(label: string) {
  fireEvent.click(await tile(label));
  return within(await screen.findByRole("dialog", { name: label }, { timeout: 4000 }));
}
