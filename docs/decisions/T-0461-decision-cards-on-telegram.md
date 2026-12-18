# T-0461: Decision cards are answered from Telegram

1. **A question's card on the phone carries every option as a button and what the inbox card shows to choose by**
   (changes 251, follows 246).
   - Chosen: a question or Dispatcher card offers each option (up to `PHONE_CHOICES`, 8) as a button that answers
     with the option's label, as the inbox card's button does. The recommended option is starred. Two or three short
     labels share a row; longer or more options get a row each, labels cut at 60 characters (never through an emoji).
     A Worker question with a single option gets its one button too: the inbox card offers it the same way.
   - At the summary level the quote holds the card's What / Why / Risk / Result lines (`brief`), the question's
     detail, and the options with their descriptions and the recommended one marked. When no option has a description and
     every label fits its button, the buttons say it all and the list is left out. The pages its refs name (an artifact, a PR) go as link buttons, or as a list
     past three, named after their address as a result's links are. A file on the computer is not linked.
   - At the title level only labels with nothing to read first get buttons (251's "never chosen blind"); a card whose
     options have descriptions is answered on the computer.
   - Unchanged from 251: permissions and bot proposals get no buttons; a plan gets Approve and Deny with its text;
     a reply in the user's words answers a waiting card; a card answered or withdrawn anywhere (Away included) has
     its buttons taken off and its answer shown; a stale press gets "Already handled."; only the paired owner's chat
     is read. The OS notification's buttons keep 118's rule.
   - Callback data stays `d:<decision id>:<n>`: the uuid keeps it at 41 bytes. An id that would pass 64 bytes, or
     that would not read back, gets no buttons rather than a cut one; no extra id map is kept.
   - Rejected: a second, shorter id per card kept on disk (the uuid already fits, and a map adds state that a
     restart would lose); sending descriptions at the title level (that level is for people who want only titles on
     the phone).
