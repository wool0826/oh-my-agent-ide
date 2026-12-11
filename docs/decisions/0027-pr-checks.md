27. **PR checks.**
    - `gh` checks open PRs: every 20 seconds while one is open, every 3 minutes otherwise (decision 148).
    - New conversation, review or inline comments (bots excluded) are handed to the Worker that opened the PR to address and push.
