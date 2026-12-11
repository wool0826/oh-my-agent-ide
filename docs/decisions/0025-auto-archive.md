25. **Auto-archive.**
    - Workers idle for the configured period (default 7 days) are archived. Workers with an open PR or a task waiting for a merge are not.
    - If the Dispatcher gives an archived Worker new work, it is restored automatically.
