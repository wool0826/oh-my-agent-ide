# T-0401: Board card size on hover

1. **A board card keeps the room for its buttons at all times, as tall as the buttons reach into the title.**
   - Why: the room (a float beside the title's first lines, follows T-0396) was there only on hover. It was taller
     than one title line and could rewrap a title, so the card grew on hover and shrank when the pointer left; near
     the bottom edge that could flicker.
   - Its height is the buttons' bottom less the title's top (`space-4 + control-sm - space-8`), not `control-sm`: a card
     with buttons and a one-line title is 4px taller than before at rest, not 7px.
   - Rejected: buttons over the title with no room (they cover its end, audit L8), and keeping the room only on hover.
   - Sidebar rows (Worker Stop/Open, queue menu) were measured and keep their height on hover; left as they are.
