// Settings is one page with every section. Tests reach a section the way a person does: from the Settings sidebar.
import { fireEvent, screen, within } from "@testing-library/react";

/** Picks a section from the Settings sidebar (Settings must be open) and returns its region once it shows. */
export async function settingsSection(name: string) {
  const nav = await screen.findByRole("navigation", { name: "Settings sections" });
  fireEvent.click(within(nav).getByRole("button", { name }));
  return screen.findByRole("region", { name });
}
