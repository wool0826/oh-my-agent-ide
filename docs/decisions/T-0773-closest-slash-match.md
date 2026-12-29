# T-0773: the closest match in the "/" list

The user asked to pick the most similar item right away when searching with "/".

1. **One rule ranks commands and skills, built on the command palette's matcher.**
   - `src/shared/slashRank.ts` takes the palette's `wordRank` (start, a word's start, any part) and adds the name itself before it, the letters in order and the description after it.
   - `wordRank` now sees a word that starts with the query later in a title too, not only at the first place it is found. The palette gains the same.
   - Rejected: a scorer of the list's own, which would be a second copy.
2. **A group moves up with its closest row.**
   - So the first row is always the closest and each heading still comes once. Rejected: one flat list, which would repeat headings.
3. **Skills that finish loading move the choice only while the arrows have not.**
   - Typing another letter always chooses the closest again.
   - The list a pick left open stays when the skills come in after the pick; before, it was closed.
4. **Tab takes the chosen row for commands too**, `/compact` included, as Enter does.
