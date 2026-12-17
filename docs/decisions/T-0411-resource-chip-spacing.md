# T-0411: Resource chip spacing

1. **The chip takes the Away button's padding and the strip's 8px rhythm.**
   - Padding `--space-12` on each end (as `.awaybtn`, `.uchip`, `.tbtn.wide`), was `--space-8`; content centred.
   - A label sits on its value's baseline (`align-items: baseline`), and a value has no minimum width, so the gaps stay fixed whatever the digits; the chip keeps its width (sizeChip, from the widest values) and its content stays centred.
   - The CPU and MEM pairs stand 8px apart, the strip's gap between controls; was 4px, the same as label to value, so the chip read as one run.
   - Rejected: 12px between pairs. The chip yields first when the strip is short (T-0396), and 4px more hid it at 1440px with the sidebar open and no account. With 8px it shows and hides in the same cases as before.
2. **The empty and paused usage states no longer push the chip away.**
   - `.usage-empty` and `.usage-off` keep `margin-left: auto` only when Find is not before them, as `.usage` already did. Two auto margins split the free space and left about 100px between the chip and "Add an account".
3. **The popover and the Monitor view are unchanged.**
   - The popover uses `dropPlace`, the same as the usage popover: 4px below the chip, right edges aligned. The Monitor header and the popover rows had no spacing issue.
4. **The first monitor flow runs with one account.**
   - Without an account, the "Add an account" link is wider than one account's rings and left the chip 2px of slack at the default size. An account is how the app is used.
