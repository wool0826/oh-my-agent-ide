// Archiving a Worker on the user's word, from its menu or by the Dispatcher's archive_worker.
import { workers } from './agents/workers';
import { runs } from './runs';

/** Refused while the Worker works; its dev server stops only once it may go. */
export function archiveWorker(id: string) {
  workers.checkArchive(id);
  runs.stop(id);
  return workers.archive(id);
}
