# Part data

Builds what no graphics card or processor reports about itself: `packages/core/src/data/gpuChips.json`, `gpuCards.json`, `cpus.json` and `jedec.json`. Code reads them through `packages/core/src/partData.ts`.

```
node tools/part-data/build.mjs             # downloads the id lists and writes the four files
node tools/part-data/build.mjs some-dir    # uses the lists in some-dir, and saves there any it lacks
```

It needs Node 22.18 or newer. After it, run `pnpm --filter @rig/core exec vitest run test/part-data.test.ts`.

`node tools/part-data/boardIds.mjs [some-dir]` does the same for `boardChips.json` (which chipset and host bridge a PCI id is, from pci.ids) and `cpuSteppings.json` (what Intel calls each stepping and the newest microcode it has published, from its [release notes](https://github.com/intel/Intel-Linux-Processor-Microcode-Data-Files)). Run it now and then, so the newest microcode stays true, and update the month in the `cpu.microcodeNewest` line of `packages/core/src/sheet/fields/cpu.json`.

## Where the figures come from

`tables/*.txt` holds the facts read by hand from the pages each `page` line names. The page copies read were saved between July and December 2026. To add a part, add a row under its page and build again. Never copy from TechPowerUp, WikiChip or a data set made from them, and leave a figure out when no page gives it.

| Source | Used for | Licence | Fetched |
| --- | --- | --- | --- |
| Wikipedia: the GeForce, Radeon, Arc, Zen and Intel "Lake" pages, "Transistor count" and "List of Intel Core processors" (every page is listed in each file's `source`) | Units, clocks, power, dates, dies, sockets | CC BY-SA 4.0 | 2026-12-24 |
| [pci.ids](https://pci-ids.ucw.cz) | Device id to chip and card | BSD-3-Clause (it offers the GPL too) | 2026-12-24 |
| [NVIDIA open-gpu-kernel-modules](https://github.com/NVIDIA/open-gpu-kernel-modules) README | NVIDIA's own card names | MIT | 2026-12-24 |
| [AMD device_info](https://github.com/GPUOpen-Tools/device_info) | AMD device and revision to card | MIT | 2026-12-24 |
| [libdrm](https://gitlab.freedesktop.org/mesa/drm) `data/amdgpu.ids` (from Ubuntu's libdrm-common 2.4.125) | The same | MIT | 2026-12-24 |
| [Linux](https://github.com/torvalds/linux/blob/master/include/drm/intel/pciids.h) `include/drm/intel/pciids.h` | Intel device id to chip | MIT | 2026-12-24 |
| [Intel compute-runtime](https://github.com/intel/compute-runtime) | Intel's own names | MIT | 2026-12-24 |
| [jep106](https://github.com/Yatekii/jep106) (JEP106BL, February 2025) | Memory maker codes | MIT or Apache-2.0 | 2026-12-24 |
| Single facts from makers' pages: intel.com specifications and microcode release notes, nvidia.com's GeForce comparison and newsroom, amd.com's newsroom | See below | facts only | 2026-12-24 |

The three files with Wikipedia figures (`gpuChips.json`, `gpuCards.json`, `cpus.json`) and `tables/*.txt` are adapted from Wikipedia and stay under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). `jedec.json` is MIT. An app that shows the figures must credit them: `partSources()` gives the list.

## How to read the figures

- `released` is the day a part went on sale, `announced` the day its maker showed it. NVIDIA showed the RTX 3070 on 2020-09-01 and sold it from 2020-10-29. A date is only as exact as its page: `2023-02`, `2022-Q2`, `2015`.
- An id with several cards holds a list. `gpuCardOf` picks by revision, name and memory type, and gives only what the rest agree on.
- A range like `[80, 125]` is what the maker lets laptop builders choose from.
- The boost clock of Kepler cards is NVIDIA's average boost, not the highest one.
- `dies` lists the parts of a processor made of several dies. Makers publish no one figure for those.

## What was changed from the pages

- Wikipedia joins cells that hold the same figure. A joined cell counts for every row it covers.
- Six RX 6000 laptop rows, the WX 3200 and the RX 640 with 512 shaders gave texture units that don't fit their shaders. The desktop card with the same units, and AMD's design (four to every 64 shaders), give the figure used.
- Wikipedia dates the R7 240, 250 and 260X and the R9 270X and 280X 8 August 2013. AMD's releases say 8 October 2013.
- RTX 4080 SUPER and RTX 5070 base clocks are NVIDIA's own, which differ from Wikipedia's.
- The Core i5-6500, i5-6300HQ, i7-6700HQ, i7-6820HQ, i7-6820HK, i7-9700, i7-10700K and Core Ultra 5 245K rows are checked against intel.com.

## Where the pages disagree

- GA106: 12,000 million transistors is used ("Transistor count"). The desktop RTX 3050 and 3060 rows say 13,250.
- GP102 11,800 (or 12,000). Vega 10 486 mm² (or 484, 495). Tonga 359 mm² (or 366). AD107 159 mm² (or 146). AD106 188 mm² (or 190). Rembrandt 208 mm² (or 210). Ryzen 1000's die 213 mm² (or 192).
- Alder Lake's 2+8 core die is left out: the page's 541.5 mm² can't be right.

## Not published anywhere we may use

Die size and transistors of GM108, GF106, GF117's die, Navi 12, Vega 12, ACM-G12, BMG-G31, Phoenix 2, Krackan Point and Panther Lake; Intel's processor dies from Kaby Lake to Comet Lake, and Raptor Lake; the units and clocks of the GeForce MX230 to MX570, and of NVIDIA's workstation cards (they have a name and a chip).
