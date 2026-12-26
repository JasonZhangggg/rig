# What a click does

One gesture means one thing everywhere in Rig, and it's what Windows and Task Manager taught people to expect. Every place that shows a thing (a table row, a cell, a chart) follows this map, and `packages/ui/test/clicks.test.tsx` presses each one (`clicks-apps.test.tsx` for Performance's Apps).

| Gesture | Means |
| --- | --- |
| Left click | Open it, or pick it. Never changes the PC. |
| Double click | The same as a left click. Nothing needs one, and a second click never undoes the first. |
| Right click, the menu key, Shift+F10, or a long press on a touch screen | Everything you can do with it. |
| The ⋯ button on the row, shown on hover and focus | The same menu, for anyone who doesn't right click. |
| Ctrl+F | The page's find box. |
| Ctrl+C on a row | Copy it. |
| Arrow keys in a list | Move from row to row. Enter opens, Delete asks to end it, a letter jumps to a name. |
| Esc | Close what's open, then clear the search. |
| Hover | Say what a shape or short word stands for. Nothing is only in a hover. |

A menu lists what people come for first, then ways to look, then Copy, then what can lose work, last and in red. An item that can't be used stays, greyed, with why. An item that changes the PC ends in "…" and opens Rig's usual card, which says what will happen and waits for a yes.

## Performance

| What | Left click | Right click |
| --- | --- | --- |
| A place in the list at the side | Go there | Open, Its specs, Record it, Copy what it reads now |
| An app | Its details, at the side | Switch to, Close, Pause or Resume, Efficiency mode, Priority, Processor cores, See its processes, Open file location, Search online, Properties, Startup setting, Copy, End |
| The arrow before an app | Its windows and processes, under it (Right and Left on the keyboard) | The app's menu |
| One of an app's cells (processor, memory…) | Its details, drawing that number, its processes in order of it | The app's menu |
| One of an app's windows | The app's details | Switch to the app, Copy its title |
| A process | Its details | The app's menu for that one process, and End it and what it started |
| Part of Windows, a service's process or Rig | Its details | Ways to look, Copy, and End greyed with why |
| A column's heading | Sort by it, then the other way round | Sort up, Sort down, Hide it, Choose columns |
| A service | Its details | Start, or Stop and Restart, How it starts, Go to its process, Search online, Copy |
| A startup app | Its details | Turn on or off, See it running, Open file location, Search online, Properties, Copy |
| A startup app's switch | Drafts it; Review changes asks | The startup app's menu |
| A person signed in | Their processes | See their processes, Copy |
| What an app used before | What it uses now, while it runs | What it uses now, Search online, Copy |
| A chart | Pin the moment under the pointer, so its numbers stay | What to draw, The apps at that moment, Copy the numbers, Save as a picture, See it over the day |
| A core | Its own chart | Usage, Clock, Temperature, See every core, Copy |
| A figure over a chart | Draw it in the chart | Draw it, See it over the day, What it means, Copy |
| A sensor | Its chart and what it means | Its chart, See it over the day, Record it, Copy, Copy its row |
| A crash or a game on a chart | What happened | Closer look, Ask about it, Copy |

## My PC

| What | Left click | Right click |
| --- | --- | --- |
| A part, in the picture or the list | Its page | Its specs, Its performance, Its manual, Ask about it, Copy its name |
| A spec | What it means, when there's more to say | Copy the value, Copy name and value, What it means, Search online |
| A block on a drive | What's in it | See what's in it, Open in File Explorer, Free up space, Copy |
| A device | Its page | Its page, Look for a driver, Copy its name, Copy its hardware ID |

## Problems

| What | Left click | Right click |
| --- | --- | --- |
| Something Rig found | What it is and what to do | See what to do, The driver, Ask about it, Mark done, Copy |
| A crash or an event | What happened | What happened, The readings around it, Ask about it, Search online, Copy |

## Home, Tune and Changes

| What | Left click | Right click |
| --- | --- | --- |
| A card on Home | What's in it | Its own link, Options, Move or resize, Hide |
| Something to look at | What to do | The same as on Problems |
| A setting to tune | Its detail, under the row | Open, Ask about it, Copy |
| A change | What it did | What changed, Undo or Redo, Ask about it, Copy |

A row that opens something is one target from edge to edge (`row-whole` and `row-opener` in `styles/rows.css`, drawn by `OpenRow`, `PageRow` and `Row`), and its own buttons stand over that. One dialog shows at a time: a second takes the first one's place, with Back (`useModal`).
