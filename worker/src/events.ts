import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { RunEventType, RunPhase } from '../../shared/types.ts';

/** Buffers run events and writes them to Firestore in small batches. */
export class EventLog {
  private buffer: { ts: number; type: RunEventType; text: string }[] = [];
  private timer: NodeJS.Timeout | null = null;
  private lastTs = 0;
  private db: Firestore;
  private runId: string;

  constructor(db: Firestore, runId: string) {
    this.db = db;
    this.runId = runId;
  }

  add(type: RunEventType, text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    // Strictly increasing timestamps keep the order stable in the UI.
    const ts = Math.max(Date.now(), this.lastTs + 1);
    this.lastTs = ts;
    this.buffer.push({ ts, type, text: trimmed.slice(0, 4000) });
    console.log(`[${type}] ${trimmed.slice(0, 500)}`);
    this.timer ??= setTimeout(() => void this.flush(), 1500);
  }

  async flush() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const items = this.buffer.splice(0);
    if (items.length === 0) return;
    const batch = this.db.batch();
    const events = this.db
      .collection('runs')
      .doc(this.runId)
      .collection('events');
    for (const item of items) batch.set(events.doc(), item);
    batch.update(this.db.collection('runs').doc(this.runId), {
      heartbeatAt: Date.now(),
    });
    await batch
      .commit()
      .catch(error => console.error('Event flush failed', error));
  }

  async phase(phase: RunPhase, note?: string) {
    await this.db.collection('runs').doc(this.runId).update({
      phase,
      heartbeatAt: Date.now(),
    });
    this.add('status', note ?? `Vaihe: ${phase}`);
  }

  /** Phase plus the latest note, kept on the run so a later attempt can read it. */
  async progress(phase: RunPhase, note: string) {
    const summary = note.trim().slice(0, 500);
    await this.db
      .collection('runs')
      .doc(this.runId)
      .update({
        phase,
        ...(summary ? { summary } : {}),
        heartbeatAt: Date.now(),
      });
    this.add('status', note);
  }
}

export { FieldValue };
