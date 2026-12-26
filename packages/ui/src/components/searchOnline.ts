/** Opens a web search in the browser: a link pressed for the person, since the desktop app opens links, not windows. */
export function searchOnline(...words: (string | undefined)[]) {
  const a = document.createElement("a");
  a.href = `https://www.google.com/search?q=${encodeURIComponent(words.filter(Boolean).join(" "))}`;
  a.target = "_blank";
  a.rel = "noreferrer";
  a.hidden = true;
  document.body.append(a); // In the page, where the desktop app hears the press.
  a.click();
  a.remove();
}
