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
