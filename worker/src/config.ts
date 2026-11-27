import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

export const RUN_ID = process.env.RUN_ID ?? '';
export const WORKDIR = process.env.WORKDIR || '/workspace/repo';
export const APP_URL = process.env.APP_URL || 'https://kancode.celssi.fi';
const FIREBASE_PROJECT = process.env.FIREBASE_PROJECT_ID || 'kancode-celssi';

/** Agent retries after the project's test commands fail. */
export const VERIFY_RETRIES = 2;
/** How long to wait for CI checks to register before evaluating the PR. */
export const CI_GRACE_MS = 20_000;

export const db: Firestore = getFirestore(
  getApps()[0] ?? initializeApp({ projectId: FIREBASE_PROJECT })
);
