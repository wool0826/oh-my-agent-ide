# T-0850: A decision card's own-words field left empty

1. **An option pressed out of an empty field answers at once; only words make the press a mark.**
   - Changes rule 2 of T-0682, where being in the field was enough: the press only marked the option and put the focus back
     in the field, so the next press took the mark off again, and so on. It read as a dead button.
   - To send an option with words, the words now come first. How they are kept and sent is as before.
   - The rule is `optionPress` in `src/shared/opinion.ts`, which every place that draws a card goes through.
   - Rejected: marking on the first press and answering on the second (still one press too many).
2. **While the mouse is down on a decision card, its panel is not drawn again; the draw runs right after the click.**
   - The trays replace their whole markup on a state push. A push between the button going down and up replaced the button,
     and the browser sends no click then. Leaving a half-composed Korean syllable by the press did the same.
   - It is `holdWhilePressed` in `src/renderer/ui/core.ts`, beside the wait for a composition, for both trays and Today.
   - Rejected: patching the trays' elements in place. The button would stay but could still move under the pointer.
