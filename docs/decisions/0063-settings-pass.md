63. **Settings pass.**
    - **Add account** starts with the sign-in method (Token or This PC's login). The token field and the matching button show only for the chosen method; the method choice is hidden once a PC login is registered.
    - **Memory** has two groups. IDE memory: its folder (Open) and the remote. Claude Code: which rule files were found, a switch for passing user rules to agents (`claudeRules`), a switch for sharing the repository's Claude Code memory with Workers (`claudeMemory`; off turns Claude Code auto-memory off for Workers instead of one per worktree), and the Claude Code folder (Open). Changing either switch gives the Dispatcher a fresh session; Workers pick it up when their session starts.
    - The text preview in Display uses the chat window's background instead of black.
    - The company GitHub host keeps only the host name (scheme, path and case are dropped).
