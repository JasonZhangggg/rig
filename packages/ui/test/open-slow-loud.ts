import { fireEvent, screen } from "@testing-library/react";

/** Opens the quick "Slow or loud?" check the way a person can from any page: search. Home's button starts the guided check. */
export async function openSlowLoud() {
  await screen.findByRole("button", { name: /Search or ask/ }, { timeout: 5000 });
  fireEvent.keyDown(document, { key: "k", ctrlKey: true });
  fireEvent.change(await screen.findByRole("textbox", { name: "Search" }), { target: { value: "why is it slow or loud" } });
  fireEvent.click(await screen.findByRole("button", { name: /^Why is \w+ slow or loud\?/ }));
}
