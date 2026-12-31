// Work that waits its turn, a few at a time (T-0878). Pictures and pages of the file previews each have a lane, in the
// window (renderer/ui/previewFeed.ts) and in main (main/previews.ts), so a slow page never holds up the pictures.

export class Lane {
  private readonly waiting: { key: string; go: () => void }[] = [];
  private busy = 0;

  /** `max`: how many run at once. */
  constructor(private readonly max: number) {}

  /** Runs `fn` when its turn comes; one that fails lets the next go on. */
  run<T>(fn: () => Promise<T>, key = ''): Promise<T> {
    return new Promise((ok, no) => {
      this.waiting.push({ key, go: () => { fn().then(ok, no).finally(() => { this.busy--; this.next(); }); } });
      this.next();
    });
  }

  /** Whether work under this key still waits. */
  has(key: string) { return this.waiting.some((w) => w.key === key); }

  /** Takes out what waits under this key: it never runs, and its promise stays open. */
  drop(key: string) {
    for (let i = this.waiting.length - 1; i >= 0; i--) if (this.waiting[i].key === key) this.waiting.splice(i, 1);
  }

  private next() {
    while (this.busy < this.max && this.waiting.length) { this.busy++; this.waiting.shift()!.go(); }
  }
}
