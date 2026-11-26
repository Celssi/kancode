import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const PROJECT = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? '';

function app() {
  // Application default credentials: the Cloud Run service account in
  // production, `gcloud auth application-default login` locally.
  return getApps()[0] ?? initializeApp({ projectId: PROJECT });
}

export const adminAuth = () => getAuth(app());
export const adminDb = () => getFirestore(app());
