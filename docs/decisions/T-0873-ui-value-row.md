# T-0873: The row of a UI value keeps its field in place

1. **The name and what the row says about it wrap; the reset button and the field do not move.**
   - Name, unit, badge, warning and range error are in one part (`.uv-name`) that takes the room left over. Before, none
     of them could shrink, so they pushed the field out: by 71px in the row of the report, on Windows as well.
   - Rejected: a wider list (takes room from the example, and a wider font fills it again) and a name cut with "…"
     (its tooltip names the token, not the name).
2. **A second line fits into the height of one row.**
   - The part reaches into the row's padding, so a badge under the name does not make the row taller. Only a name that
     needs two lines itself (a large or wide font) can.
3. **"Actual" has a line of its own under the name, and keeps it while it is hidden.**
   - As the reset button does. Nothing in the row moves when it comes and goes under a drag; the name of that one row
     stands a little higher than the others.
   - Rejected: beside the name where it fits. In Korean it just about fits, so it would change lines with its digits.
   - A colour's contrast warning gets no such room: most names have it beside them, and the field stays in place anyway.
4. **While a typed number is out of range, the range stands in the badge's place.**
