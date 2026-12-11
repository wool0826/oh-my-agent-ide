143. **A segmented control that is drawn anew still slides its pill** (asked for by the user: the right sidebar's tabs and "Daily / When a PR merges").
    - **Why they did not:** the toolbar's control stays in the page, so its pill travels from where it was. The right sidebar is written whole on each draw, so its controls were new elements with no pill to start from, and the pill appeared in place.
    - **How:** `glide` remembers where each control's pill last was, by the control's name (its id, its hidden input's id, or its panel and label). A new control whose choice differs starts its pill there and lets it travel, with the same motion as the toolbar.
    - Nothing changes for a control drawn again with the same choice, or for one seen for the first time.
