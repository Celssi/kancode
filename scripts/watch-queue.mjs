#!/usr/bin/env node
/**
 * Poll Firestore run/ticket state (local dev). Usage:
 *   node --env-file=.env.local scripts/watch-queue.mjs
 *   node --env-file=.env.local scripts/watch-queue.mjs 45   # seconds between polls
 */
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const intervalSec = Number(process.argv[2]) || 60;
const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const db = getFirestore(getApps()[0] ?? initializeApp({ projectId }));

async function snapshot() {
  const [running, queued, failedTickets] = await Promise.all([
    db.collection('runs').where('status', '==', 'running').get(),
    db.collection('runs').where('status', '==', 'queued').get(),
    db.collection('tickets').where('status', '==', 'failed').get(),
  ]);
  const lines = [
    `\n=== ${new Date().toLocaleString('fi-FI')} ===`,
    `running ${running.size} · queued ${queued.size} · failed tickets ${failedTickets.size}`,
  ];
  for (const doc of running.docs) {
    const r = doc.data();
    const t = (await db.collection('tickets').doc(r.ticketId).get()).data();
    lines.push(
      `  ▶ ${(t?.title ?? r.ticketId).slice(0, 52)} | ${r.phase} ${r.activity ?? ''} | ${r.runnerExecutor ?? '?'}`,
    );
  }
  for (const doc of queued.docs) {
    const r = doc.data();
    const t = (await db.collection('tickets').doc(r.ticketId).get()).data();
    lines.push(`  ○ jono: ${(t?.title ?? '').slice(0, 52)}`);
  }
  for (const doc of failedTickets.docs) {
    lines.push(`  ✗ failed: ${doc.data().title?.slice(0, 52)}`);
  }
  console.log(lines.join('\n'));
}

console.error(`Kancode jono-seuranta (${intervalSec}s)`);
for (;;) {
  await snapshot().catch((e) => console.error(e));
  await new Promise((r) => setTimeout(r, intervalSec * 1000));
}
