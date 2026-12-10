95. **An "Add repository" button in the Repositories view.** Before, a repository could only be added by asking the Dispatcher or from first-run setup, and the empty view only said there were none.
    - The button sits in the view header next to the count, and in the empty state.
    - It opens a short form in the right panel: a URL, `org/repo` or local folder (with Choose folder…) and an optional description. It calls the existing `repo:add`, and the new repository is selected with a toast once it is cloned.
