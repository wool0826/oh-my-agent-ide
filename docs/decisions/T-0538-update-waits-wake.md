# T-0538: An update waits for the Dispatcher's wake for Worker news

1. **A restart into an update also waits while the Dispatcher is in the settle wait before its turn for Worker news.**
   - It counts as the existing Dispatcher blocker (`ApplyBlockers.dispatcher`), so Settings shows the same
     "Dispatcher" wait and the update_app card is unchanged.
   - Only the timer's few seconds count (`dispatcher.wakeSoon`), not news held by a usage limit or waiting for a free
     account: those stay in `pendingUpdates` across a restart, and waiting on them could hold an update for hours.
   - Rejected: `wakePending` as is (true for the whole of a usage-limit hold).
