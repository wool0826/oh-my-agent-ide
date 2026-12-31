# T-0870: Answering a command run with "!" from its card

1. **A run's input is a pseudo terminal; its output and errors stay on pipes.**
   - The task asked to choose between a plain input pipe and the pseudo console the side terminal has. This is the pseudo
     console, for the input only (`answerable` in `src/shared/shellInput.ts`): every program the line starts finds a terminal
     to ask on, Ctrl+C and the end of input are the terminal's own, and what is typed shows by the terminal's echo.
   - Output and errors go where they always went, so a command that never asks prints the same: no colours, no pager, no
     lines cut at a width, errors still told apart, and the Dispatcher and Workers get the same text. Compared on Windows and
     Linux.
   - Rejected: a plain pipe. `rg` without a path and others would read it and wait for ever, and npm, git and `Read-Host`
     would still not ask. Rejected: all of it on the pseudo console. That mixes errors into the output, starts pagers, and
     what the card and the Dispatcher get would be a drawn screen.
   - `gh` asks only while its output is a terminal too. Its commands that ask (`asksOnScreen`: `gh auth login`,
     `gh pr create`, …) get their output there as well; `gh pr list` and the like do not.
   - It is the side terminal's PTY host, with a second kind of job (`Ptys.job`); there is no second host.
2. **With no pseudo terminal, a line runs as before, with its input closed and no field.**
   - node-pty missing, `OMA_PTY=0`, a line too long for Windows to hand over, and the line mode of the side terminal.
   - After-merge scripts too: the app starts them by itself, so nobody is there to answer. Saved scripts run by the user or
     approved on a card are answered like any "!" line.
3. **The card's field is there for as long as the run takes input, not only when a question was seen.**
   - No system says that a program is reading. The app goes by the words of an unfinished last line (`runAsks`), and only to
     move the focus there and to mask the field. The focus moves only when the user has nothing typed and the card is in sight.
   - Ctrl+C is the terminal's; Ctrl+D and Ctrl+Z end the input, and the arrows move in a menu, while the field is empty.
     Space ticks a choice once an arrow was used. Escape goes back to the composer.
4. **What is typed shows only by the terminal's echo, and a masked answer never does.**
   - A program that turns the echo off therefore leaves nothing of the answer in the output, whatever its question says.
   - The field is masked when the question names a password, passphrase, token, code and the like. The echo of such an answer
     is taken out of the output, and so is the answer itself (4 characters or more) if the program prints it later.
   - Whether a program turned the echo off cannot be read from outside on Windows, so a secret asked for in other words is
     readable in the field while it is typed. It is still not kept or sent.
5. **Output that a program draws over is kept as it looks, not as it was sent.**
   - A menu drawn again after each arrow key takes the place of the one before (`src/shared/runScreen.ts`). Only cursor codes
     that move up or across do this, so progress lines and all other output are kept as before.
6. **Known limits.**
   - A program that waits only because its input is a terminal now waits here too, as in any terminal: `vitest` without `run`
     stays in watch mode. Stop or `q` ends it.
   - On Windows a run stopped or ended with Ctrl+C leaves its console host until the app quits, as a closed tab of the side
     terminal does: node-pty can close a console only while its first process is there.
   - On Linux the PTY host was seen stuck in a few tries with `cat` waiting for input, most likely because newer versions of
     `cat` hold the pipe's lock while they wait on the terminal. Not seen again in several hundred tries, and not proven.
