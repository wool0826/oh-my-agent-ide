# T-0397: Less text on screen (UI audit T-0384, section 4)

1. **Reasons, confirm bodies, tooltips, placeholders and setting labels are short noun phrases joined by " · ", not sentences.**
   - Applies the audit's wording (T1–T18) in en and ko: queue why/starts (`shared/queueWhy.ts`), decision reasons (`shared/askWhy.ts`), cancel, remove and archive confirms, tooltips and placeholders.
   - `queueWhyText` and `reasonText` join their parts with " · " instead of a space, so a tooltip or notification reads as one line of phrases.
   - Error, warning and empty-state messages stay, as short phrases ("No account", "Open tasks · finish or cancel first").
   - Removed rather than shortened: the local repository's paragraph (its pill carries the tooltip), the "Remember this?" header tooltip, the terminal's empty-state tooltip and the keep-awake note.
2. **An always-ask rule's risk moves from the reason to the rule's risk badge tooltip.**
   - `ruleRisk` (`shared/askWhy.ts`) gives the phrase; `permissionBrief` puts it on the rule tag (`tip`), and the card's pill shows it on hover and focus.
   - The reason row keeps only "Always asks · {rule}", so the card no longer repeats the risk in a sentence.
   - Rejected: dropping the risk phrases (they say what can go wrong, which the badge alone does not).
3. **Row actions in Settings and the Stop, Clear, Try again and Expand buttons are icon buttons with `aria-label` and a tooltip.**
   - Icons: refresh (`s-refresh`), reveal folder (`s-folder`), choose a path (`s-pencil`), default size (`s-undo`), remove token (`s-x`), stop (`s-stop16`, as in the sidebar), clear output (`s-trash`), expand (`s-chev`).
   - Their labels got clearer as names ("Open folder", "Default size", "Remove token") because they are now only read as tooltips and by screen readers.
   - The command palette got its own `aria-label` ("Command palette"), since its placeholder is now just "Search".
