1. **State is a single JSON file, not SQLite.**
   - Tasks, Workers, decisions and chat live in `<home>/data/state.json`, written atomically and batched every 300 ms.
   - Worker conversations go to `<home>/data/workers/W-xx.jsonl`.
   - Why: without native modules, Windows and macOS packaging stays simple. A personal tool has little data.
