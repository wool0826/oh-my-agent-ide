# T-0414: Room around the Monitor table's rows

1. **The Monitor table's cells take their padding from two properties on the table, and a group's processes are a nested row with less.**
   - Card 8/12px (was 4/8), header and group cells 8/10px (was 6/8), process rows 4/10px (was 2/8). Columns are 20px apart (was 16).
   - Why: the process rows were 19px tall with 2px above and below, the tightest rows in the app. At 4px they match the sidebar's nested rows (`.sub .row`, chat handoff `.hrow`). Group rows (8px) are as roomy as a board card.
   - The table is about 16% taller for the same rows (group 44.5 to 48.5px, process 19.4 to 23.4px). It still does not scroll sideways at 900, 1280 or 1440px.
   - Process names still start under the group's name (the indent is the glyph plus its gap). A deeper indent was rejected: the smaller, secondary text already marks them as children.
   - Other lists already had at least 4px above and below, or a 28px minimum height, and were left as they are: sidebar rows 6/8, nested rows 4/8, menu and palette items 0/8 with a 28px minimum, board cards 8/10, Settings rows 8/16, decision cards 12. Changing them would move hit areas and hover sizes that T-0396, T-0401 and T-0404 fixed.
