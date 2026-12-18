# T-0447: repository names in the terminal's folder menu

1. **A menu row's quiet value gives way to its name, and a path loses its start, not its end.**
   - The terminal's folder menu already used the repository name as the label, but the path beside it (`.menu-item small`) did not shrink, so a long path pushed the name out of the row.
   - Fixed in the menu component, not in the terminal alone: the name keeps its width, the value takes the room left and is cut at its start (`direction: rtl` with left-to-right marks, so slashes keep their order), so the folder name at its end stays in view. Every menu that shows a path (the `!` folder menu, scripts, side question) gets the same.
   - Rejected: dropping the path from the row (two repositories with the same name in different places could not be told apart) and cutting it at its end (the part that differs was the part hidden).
2. **The full path is the row's tooltip in the terminal's folder menu.**
   - `Opt.tip` sets `data-tip` on a menu row; the terminal's repository rows use it for the path.
   - The trigger keeps "in <name>" as it was; IDE home is the only entry without a repository name and keeps its label.
