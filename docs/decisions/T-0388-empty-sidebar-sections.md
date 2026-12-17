# T-0388: Empty sections in the left sidebar

1. **A sidebar section with nothing in it is not drawn at all: no heading, count, controls or empty text (`shared/sideRail.ts` `secShown`).**
   - Changes 334, which kept every heading with a 0 so the rail always had a place to jump to. The user asked for the
     empty headings to go.
   - Covers every section: Needs your decision, Running, PRs in review, Queue (with its slot dots and Clear), Stopped
     with an error, and History. In History each row (Done today, Archived Workers) shows only with a count, and the
     History heading only over one of them.
   - PRs in review stays while its heading carries a button (merge all, merge queue open) even with no PR row, so the
     button is not lost.
   - A section comes and goes through the panel patch of T-0395: the other sections keep their elements, focus and
     scroll, and nothing flickers. Away is in the top strip, not the sidebar, so it has nothing to hide.

2. **The Bots section stays as its one heading line with New bot (+) when there is no bot, now without the 0.**
   - Follows T-0352 (with no bot the section is that one line). It reuses the existing heading and its + button, and
     keeps New bot where it is when there are bots, so nothing moves when the first bot arrives.
   - Rejected: + on the rail's Bots button (that button jumps; two actions on one target), + in the rail's foot (the
     foot holds app-wide controls: moon, gear, fold), and hiding the section with New bot only in the Bots view (one
     more click to start the first bot).

3. **The rail keeps all eight buttons in their places; the button of a section the panel does not show is dimmed and inert (`aria-disabled`).**
   - Follows 334 (fixed buttons, dimmed at zero). A click on it does nothing, not even open a put-away panel: there is
     nothing to scroll to. Its tooltip and name with the 0 stay.
   - When the marked section goes away (its last row left), the mark moves to the section now at the panel's top.
   - Rejected: hiding the buttons too (the rail would shift under the pointer as work comes and goes).
