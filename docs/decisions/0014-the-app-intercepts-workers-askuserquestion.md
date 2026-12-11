14. **The app intercepts Workers' AskUserQuestion.**
    - First the Dispatcher model checks memory and answers only with clear support (structured output).
    - Without support, the question goes to the decision inbox and the Worker waits.
    - It never answers questions that are hard to undo: cost, security, deleting data, making something public.
