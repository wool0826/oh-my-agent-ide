22. **Usage comes from three places.**
    - Token accounts: Claude Code's usage endpoint every 5 minutes.
    - Rate-limit events from every session.
    - The session usage API after each turn (at most once a minute). This also fills tokens without endpoint access and the login account.
