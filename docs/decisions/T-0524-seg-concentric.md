# T-0524: Concentric segments in a pill

1. **A segment is never narrower than it is tall (`min-width` = its `min-height`), so its round ends are concentric with the pill.**
   - The pill and its segments were both `--radius-full`, which is concentric (inner radius = outer − `--space-2` padding) only while a segment is at least as wide as tall. A one-digit step tab of the decision card (22px wide, 24px tall) turned into an upright capsule.
   - Chosen in `.seg > button` (and `--control-md` for `.seg-lg`), so every segmented control and tab pill follows it; only segments narrower than tall change, by a few pixels.
   - Rejected: a separate radius token for the inner segment. Both are full rounds; the mismatch was the shape, not the radius.
