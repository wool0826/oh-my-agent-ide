# T-0875: Offer a skill for repeated requests

The user approved the plan: the card, the draft, the limits below and the switch in Settings. These are the choices under it.

1. **A kind of work is four messages on three days within 30 days, by the app's own count.**
   - Tried read-only on one real history of 40 days: these limits call for a check about every third day. Three messages on
     two days called for more than twice as many, mostly about one screen with a different job each time.
   - The helper model picks which requests are the same; the app counts them again, so a generous answer makes no card.
2. **Requests are grouped by a pair of words that often come together, not by overall likeness.**
   - Rejected: weighing rare words most, as `find_similar_tasks` does. That finds one topic (a sidebar, a file type), while a
     kind of work is in the common words ("mock-up", "artifact").
   - A numbered message is split into its items. Whole, such messages share words with everything.
   - Known limit: the same work in quite different words is not found. Asking the model about every message would find it, at
     a cost for each message.
3. **Replies, reports of something broken and messages sent with a skill do not count.**
   - A reply is an answer or more on work under way. Bugs are told apart by symptom words first, then by the helper model.
4. **At most three checks and one card a day, one card at a time.**
   - A group checked once is not checked again while more than half of it is the same. A check without an answer uses up one
     of the day's three, but the group stays free.
5. **An answered card keeps its name, its line and its message ids, not the draft or the requests.**
   - That is enough not to offer the same kind again, under another name too.
6. **Only skills are offered.**
   - The helper model says when a preference, a script or an automation fits better, and then there is no card. The same card
     can offer those later.
   - An existing skill that does the work is named on the card, without a draft.
7. **A skill is only ever a new file.**
   - An existing name is refused, in the user's folder and in a repository. A repository gets it by a Worker's PR (follows T-0200).
8. **Credentials, addresses, phone numbers and the home folder's name are taken out before the helper model reads a request.**
   - And again from its draft. A message or a draft that still holds a token is dropped whole.
   - Names of people are left to the helper model's instructions, as no pattern finds them. The user reads the draft before it is saved.
9. **The card is not sent to Telegram, as "Remember this?" is not.**
   - Requests sent from there count.
