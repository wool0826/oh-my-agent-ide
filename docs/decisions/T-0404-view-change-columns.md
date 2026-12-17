# T-0404: A view change sets the window's columns at once

1. **Switching views changes `.win`'s columns in one step; only a sidebar's own toggle moves them frame by frame (follows T-0402).**
   - T-0402 brought back the `grid-template-columns` transition. Opening the board closes the right sidebar's column and
     makes the left one a rail, so the board's cards stretched from about 98px to 224px over `--dur-slow` after the
     switch. The T-0401 flow measured them mid-stretch, and it failed on `main`. Hover was not the cause.
   - `applyPanels` adds `.view-swap` (no transition on `.win` or `.inspector`) when `ui.view` changed. It reads the new
     columns, then removes the class, so no transition starts.
   - Rejected: waiting in the test for the columns to settle. That would only hide the frames of stretched layout the
     user sees on every view switch.
