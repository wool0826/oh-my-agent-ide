# T-0554: Twin-tail mascot pack

1. **The built-in pack keeps the id `placeholder` and is named Twin-tail.**
   - Saved settings (`mascotPack: 'placeholder'`) and `BUILTIN_PACK` keep working with no migration.
   - Rejected: a new id, which would need a settings migration for no visible gain.
2. **Display sizes are a third, two thirds and all of the 128 px frame (42⅔ / 85⅓ / 128 px).**
   - User decision. A 3 px cell is then a whole 1, 2 or 3 px on screen, so nearest-neighbour scaling keeps every cell square.
   - Settings keep the S / M / L labels: they never showed the px values.
   - Whole CSS px; at 125 % or 150 % display scale a cell is not a whole device px. Accepted: nearest-neighbour still keeps it sharp, only cell widths vary by one device px.
   - An imported pixel-art pack drawn to the old 32 px spec is now scaled ×1⅓ / ×2⅔ / ×4 and its cells vary in size. Accepted: no such pack ships, and ART-SPEC now asks for 128 px frames in 3 px cells. Rejected: snapping a pixel-art pack's size to whole multiples of its frame, which would make one setting mean different sizes per pack.
   - L is 128 px, so the home strip under the sidebar needs 144 px of room; with less, the mascot hides there as before (`homeFloor`, T-0534).
3. **The frame's width on screen is not rounded.**
   - Each frame's step in the sheet is `-n × width`; a rounded width drifts against the image's real width (`naturalWidth × scale`) at 42⅔ and 85⅓ px, so later frames would show a slice of the next one. Positions are still rounded in `at()`.
4. **Every state is built from the two approved frames by moving whole cells.**
   - Front states: the frame split into layers (tails, head, body, hands, legs), moved by whole cells; legs squash, stretch or sit.
   - Placed cells, all from the 12-colour palette: faces (calm, flat, squeeze eyes; closed, frown, o, yawn mouths), raised arms, laptop, "!", sparkles, sweat drop, Z.
   - Walk: the side frame's upper body over legs rebuilt from the front leg block, near and far leg out of phase over 8 frames, a one-cell squash on the contact frames. Left is the mirror.
   - Rejected: redrawing from scratch (T-0551/T-0552 rule: trace the approved frames).
5. **Fall, land and dangle stay code transforms of the existing frames.**
   - Unchanged from T-0534; no new rows in the sheet.
