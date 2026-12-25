# T-0605: Phone messages and buttons (bugs 15, 16, 17, 18 and 31 of T-0595)

1. **A saved script goes to the phone whole, or without a Run button.**
   - Up to `PHONE_COMMAND_MAX` (1,000 characters) the card shows the script as it is, indented lines too; a longer one
     shows how it begins, with "Open on PC" in place of Run, Not now and "Answer here".
   - Same limit and rule as a permission's command (follows T-0548, changes T-0486), so there is one rule for "what
     you allow is what you read".
   - Rejected: splitting a long script over several messages; the button would sit under the last part only.
2. **The Run label typed in reply does not run a script; its card goes again.**
   - The words may answer an old or a title-only message that showed less than the whole script. The new card has the
     Run button when the script fits. Other words decline it as before.
   - Rejected: running it when the script is short enough today, which says nothing about the message replied to.
3. **An answer button carries a key of the question and its answer, not the option's place.**
   - `d:<id>:<key>`, 8 letters and digits hashed from the card's title and the answer: 47 bytes with a uuid, 59 at the
     longest id. An option that only moved still answers what its button says (changes 251).
   - A key the card does not have records nothing: "This card changed. Answer the new one.", the pressed message loses
     its buttons and the card is sent again.
   - Buttons of the version before end in a place of one or two digits, which is never a key, so they are refused the
     same way.
   - Rejected: a revision number on the card, which refuses every button after any edit; the option's text itself,
     which does not fit in 64 bytes.
4. **Step buttons of a card with several questions keep their places.**
   - Its questions and options cannot be changed (T-0500), so a place always means the same option.
5. **An album waits for each photo's download, then for the usual 1.5 seconds.**
   - A download that fails starts the wait again too, so the photos that came still go. Downloads have their own time
     limits, so an album cannot wait for ever.
   - Rejected: a longer settle time, which delays every album and still splits a slower one.
   - Locked, or files switched off on the computer, before it goes: none of its photos go, as for a single photo.
6. **A card asked for again goes once while it waits to be sent.**
   - Two quick presses on an old button would send it twice, and the first of the two would keep its buttons after the
     answer. Changed by the Dispatcher while it waits, it goes with the new text.
