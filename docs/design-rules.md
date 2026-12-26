# Design rules

The ten rules every screen in Rig keeps, and what goes with them. `packages/ui/test/design-rules.test.mjs` checks the ones a test can.

1. No colored left borders. No stripe down the side of a card, row, quote or notice, colored or not.
2. Delete extra text. If the title, the value or the layout already says it, the words go. No sentence that explains the page, no "here you can", no caption under a figure that repeats its label, no reassurance.
3. Never nest modals. A dialog, sheet or panel never opens another on top. It changes in place (with Back), or closes first. A menu over a dialog is fine.
4. Write plain copy. Short everyday words, sentence case, full words, no em dashes, no slogans, no "powerful", "seamless", "insights". A button says what it does.
5. Critique it, then delete more. After fixing a screen, look at the picture again and take out what nobody would miss.
6. Badges are for exceptions. A chip or colored dot only where something needs a look or is unusual. Never for the normal state ("On", "OK", "Healthy", "Up to date", a count that isn't a to-do).
7. No layout shift. Nothing moves when data arrives, a value changes width, a row is hovered or a chip appears. Reserve the room; tabular figures; fixed columns.
8. Make the full row clickable. If any part of a row opens something, the whole row does, with one hover fill and one focus ring. Buttons inside it still work on their own.
9. Study real apps. Prefer the pattern Windows 11 Settings, Task Manager, macOS System Settings, Linear or Raycast use for the same job.
10. Use one skeleton. Every page has the same frame (title row, then tabs or controls, then content, same widths and gaps), every list the same row, every section the same heading, every loading state the same skeleton. No page has a layout of its own without a reason.

And: features and data stay; cut words, decoration and duplicate chrome. The most useful numbers first. Each piece of information in one place. No long, flat graphs or bars. Four text sizes only: --fs 13px, --fs-lead 15px for the name of a row or a card, --fs-mid 18px for a heading and the name of a part or dialog, and --fs-big 24px for what's large, which is the page title and a page's or card's main figures. Every large figure is that one size: none is larger than the others beside it, and none is shrunk to the text's size. No comma in MHz. No live numbers on My PC. No made-up values. A left click opens or picks, a right click lists what can be done (docs/clicks.md, components/Menu.tsx: menuOn and RowMenu). Anything that changes the PC keeps Rig's card and its approval.

