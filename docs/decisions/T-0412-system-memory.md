# T-0412: the computer's memory as each system counts it

1. **macOS memory in use is Activity Monitor's Memory Used, read from `vm_stat`; Cached Files stays out of it.**
   - Cause: Electron's `getSystemMemoryInfo().free` is only the free pages on macOS, so `total − free` added Cached
     Files to the memory in use and the chip looked always full.
   - Memory Used = App Memory (Anonymous pages − Pages purgeable) + Wired (Pages wired down) + Compressed (Pages
     occupied by compressor); Cached Files = File-backed pages + Pages purgeable (`shared/sysMem.ts`).
   - `vm_stat` over `sysctl vm.page_*`: one command with every count, wired included, in a stable printed format.
   - No Mac here: the formula is checked on a `vm_stat` sample in its real format, and the macOS CI job checks the
     real output adds up within `hw.memsize`.
2. **Linux uses `MemTotal − MemAvailable` (as `free` and htop); Windows keeps Electron's `total − free`.**
   - Linux: Electron's free is `MemFree`, which counted the page cache as used. Its cache shown is buff/cache.
   - Windows: Electron's free is the available memory (free + standby), checked on this PC (18,033 MB free against
     18,122 MB Available, of which 13,165 MB standby), so the cache is already out, as in Task Manager.
3. **The Monitor's memory card shows Cached files and macOS's pressure on a last line; the chip and the popover show
   only the memory in use.**
   - The line appears only where the system gives the value (cache: macOS, Linux; pressure: macOS).
   - Pressure from `kern.memorystatus_vm_pressure_level` (1, 2, 4), a dot in the meter's green, yellow and red.
   - On macOS the chip's warning tone follows the pressure instead of 90% in use, as Activity Monitor tells a full
     memory by its pressure. Elsewhere it stays 90%.
   - Rejected: a fifth stat card (too narrow for its values at 1280px with four), the popover (no room in its row).
4. **The chip's memory is the Monitor's figure to one decimal under 100 GB (`20.4G`, was `20G`); used, total and share
   are in its tooltip and label (follows T-0407).**
   - Nothing of the memory left the chip in #438: it was `CPU 35%  MEM 20G` before and after. The user read `20G`
     against the card's `20.4 GB` as information missing.
   - `99.9G` measures as wide as `999M` (133px), so the decimal costs no width; the chip is sized from both.
   - Rejected on the chip: used/total (`20/32G`, 142px) or a percent beside it (150px). With no account at 1440px the
     chip has 134px, so it would be hidden there (T-0411).
   - Tooltip and label: `Resources: CPU 35%, memory 20.4 GB / 32.0 GB (64%)`.
   - A flow sends the macOS `vm_stat` sample through main's rules to the chip, the popover and the Monitor
     (`e2e:resMem`), including a failed `vm_stat`: the chip keeps both figures.
