# T-0366: A decision card links what to read before deciding (follows T-0362 option A, with B's 4–6)

The Dispatcher picked mock-up option A with items 4–6 of option B. These are the choices made on the way.

1. **A decision keeps its refs as `Decision.refs`: a URL or an absolute file path, a name, and the option it belongs to.**
   - The rule is `shared/decisionRefs.ts`. A Worker's question takes them from its options' descriptions (that option's) and from the question and the Worker's words just before it (the question's).
   - The Dispatcher's `request_decision` takes a `refs` list (`link`, `name`, `option`), and the links its question and context name come after them.
   - Each one appears once per option (`linkKey` for URLs; a path whatever its slashes and case), up to 12. Two options may share one mock-up. The question lists a ref only when no option has it. A ref whose option is not an option of the card belongs to the question.
   - A relative path or a folder is not a ref: the card cannot open it. A path with a space is not one either, because it cannot be told from the words around it in running text.
   - A file ref is kept only when the file exists when the card is made (`createDecision`). `/src/main/index.ts` in a sentence is a path in the repository, not on the disk.
2. **The question's refs are a `Refs` row of chips in the card's `dl.kv`. From four refs on, it shows three and a `+N` chip that opens the rest in place.**
   - A page opens in the browser and a file in its app, as the result card's links and files do. An artifact or a page has the globe icon, a picture the image icon, and any other file the document icon.
   - The chip is named as a result card's link is (`PR #12`, `Artifact`, the host), or by the Markdown link's words, or by the file's name.
   - A card folded in the tray shows the count of all its refs in its head (`shot-n`). The open card and the Worker's panel do not, because they list the refs.
3. **An option with its own refs has a view button beside it; an option without one keeps the button's room empty.**
   - With a picture, the button opens the screenshot viewer (`shot-view`) at that option. It steps through every option's pictures, has a globe button for the option's page, and has a `Choose X` button at its foot.
   - `Choose X` turns off the card's buttons as a press on the card does. The viewer closes once the answer is taken, and stays open with the error when it is not.
   - Without a picture, the button opens the option's page or its file.
   - The options of such a card stand one to a row (the `col` layout), even without descriptions.
   - Rejected: showing a claude.ai artifact inside the app. It needs the user's claude.ai login in an Electron view, so a page opens in the browser.
4. **An option's description reads its links and file paths by their short names** (`shortRefs`, related improvement).
   - A button cannot hold links, and the view button now opens them. A full path or URL filled most of the button.
5. **The `+N` chip has its own class, `refs-more`.**
   - The card's details box is `.dec .more`, and its style hit the chip's `more` class.
