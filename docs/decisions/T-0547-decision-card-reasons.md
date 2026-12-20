# T-0547: Decision card reasons, "none" risks and the recommended option

1. **A risk that says there is none is no risk.**
   - `planItems` drops "none", "n/a", "-", "없음" and the like (the plan parser's `NONE`, widened), so `RISK: none`
     shows "No risks", not "Risks 1 · none"; a Dispatcher card's risk of "none" gets no risk row (`tidyBrief`).
   - Rejected: hiding the plan card's "No risks" pill as well (it is how a plan that wrote its RISK line says so).

2. **On a card of several questions the recommended option is starred, not filled; only the picked one has a ring.**
   - The fill read as already chosen and clashed with "selection is a ring, never a fill". The star keeps the accent
     colour. A single question's card keeps its filled recommended button: nothing there is picked before a click.
   - Rejected (out of scope): showing all questions at once when there are three or fewer (the audit's other idea).

3. **Reasons are asked for concretely where agents write them, and a question no advisor looked at does not claim memory was read.**
   - request_decision's `why` and `risk`, the plan's RISK line and the advisor's basis now ask to name what is at
     stake (file, branch, PR, data, cost) and never a general phrase; `risk` is left out instead of "none".
   - With no advisor verdict (no free account, it failed, fake mode) the reason is "Memory not checked", not "No clear
     answer in memory".
