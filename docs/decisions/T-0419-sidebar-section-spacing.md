# T-0419: Sidebar section spacing

1. **Every sidebar section keeps 10px under its heading and 20px before the next heading (`--side-head-gap`, `--side-sec-gap`).**
   - Was 4px and 12px; the heading sat on the Running card and History started right under it.
   - One pair of tokens on `.side-sec h4` and `.side-scroll`, so Needs your decision, Running, Queue, History and Bots match.
   - Rejected: margins per section, which would drift apart.
