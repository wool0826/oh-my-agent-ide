235. **An attachment chip keeps the same inner padding on both sides of its name; only a chip that ends in its remove button is tighter on the right** (T-0142, follows 227 and 232).
    - Cause: `.fchip` had `padding: 2px 4px 2px 10px`, sized for the composer chip whose round remove button sits at its end. A result card's file chips (`.rfiles`, 232) have no button, so their name stopped 4px from the pill's rounded end and looked cut off.
    - Now 10px on both sides, and `.fchip:has(> button)` sets the right to 4px. The sent-message chip keeps its own 8px on both sides.
    - Rejected: a separate class per place, because the markup decides whether there is a button and `:has` follows it on its own.
