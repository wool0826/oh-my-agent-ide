# T-0722: Width of the decision cards and of the chat's lines

The user asked for decision cards that fill their tray and for a longer line of an answered decision.

1. **A decision card is as wide as its tray.**
   - Changes rule 4 of T-0644, which capped it at `--read-max`. Bubbles and sent chips keep that limit.
   - The main button of a plan keeps it too: as wide as the card it would be a bar across the window.
2. **Every event line of the chat is as wide as the chat, not the answered decision alone.**
   - They share one rule, so starts, merges and errors line up with it, and with the left edge of the cards.
   - Automatic answers and answers saved before T-0694 stood in the centre; they are as wide as the rows now.
   - The cards (requests, results) and the lines of a Worker's conversation keep their width.
3. **An answered decision keeps up to 500 characters of its question; the window cuts it after two lines.**
   - It was cut at 160 when saved, before the end of a wide line. Answers saved before keep what they have.
   - A request card's tooltip still cuts it at 160, so the pick under it stays in sight.
