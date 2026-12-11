16. **Always ask, regardless of auto mode** (PreToolUse hook):
    - force push
    - direct push to main, master, develop, release/*
    - DROP/TRUNCATE, DELETE without WHERE
    - production database clients
    - kubectl, terraform, helm changes
    - `gh pr merge`, deleting a repository or release
    - `rm -rf` of the root or home folder
    - (Editing files outside the Worker folder was on this list until decision 58.)
