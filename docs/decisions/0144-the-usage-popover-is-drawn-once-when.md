144. **The usage popover is drawn once when it opens; moving between the rings only moves the mark** (reported by the user: the bars kept filling again).
    - **Why they did:** every pointer move over the rings wrote the popover again, and cleared the timer that ends its opening motion, so each new write played the bars' fill.
    - **Now:** an open popover is left alone by the pointer. New numbers from a state update are written in place, without the opening motion, and only when something changed.
