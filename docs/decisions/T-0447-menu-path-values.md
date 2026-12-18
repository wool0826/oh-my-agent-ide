# T-0447: repository names in the terminal's folder menu

1. **A menu row's quiet value gives way to its name, and a path loses its start, not its end.**
   - The terminal's folder menu already used the repository name as the label, but the path beside it (`.menu-item small`) did not shrink, so a long path pushed the name out of the row.
   - Fixed in the menu component, not in the terminal alone: the name keeps its width, the value takes the room left and is cut at its start (`direction: rtl` with left-to-right marks, so slashes keep their order), so the folder name at its end stays in view. Every menu that shows a path (the `!` folder menu with its worktrees, scripts, side question) gets the same. A tag such as the editor menu's "Default" (`.mtag`) keeps its width.
   - Rejected: dropping the path from the row (two repositories with the same name in different places could not be told apart) and cutting it at its end (the part that differs was the part hidden).
2. **The full path is the row's tooltip, only while it is cut.**
   - `Opt.tip` sets `data-tip` with `data-tip-clip` on a menu row; every folder menu's rows use it for their path.
   - The trigger keeps "in <name>" as it was; IDE home (and "no folder") are the only entries without a repository name and keep their labels; a worktree row keeps its `W-xx · title` label.
