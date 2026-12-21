#!/usr/bin/env bash
# Creates the least-privilege service accounts for Kancode and grants them
# only what the app uses. Run once (it is safe to run again) BEFORE the first
# deploy whose cloudbuild.yaml passes --service-account; until then both
# Cloud Run resources run as the default compute account (Editor).
#
#   kancode-web     Cloud Run service: Firestore, attachments (read/write),
#                   starts and cancels runner executions, its own secrets.
#   kancode-runner  Cloud Run Job: Firestore, attachments (read), starts the
#                   next queued run when it finishes, its own secrets.
#
# The runner's agent can reach the metadata server, so whatever the runner
# account may do, a prompt-injected agent may do too. Keep it minimal.
set -euo pipefail

PROJECT=celssi
FIRESTORE_PROJECT=kancode-celssi
REGION=europe-north1
JOB=kancode-runner
BUCKET=kancode-attachments

WEB="kancode-web@${PROJECT}.iam.gserviceaccount.com"
RUNNER="kancode-runner@${PROJECT}.iam.gserviceaccount.com"

create() {
  gcloud iam service-accounts describe "$1@${PROJECT}.iam.gserviceaccount.com" \
    --project "$PROJECT" >/dev/null 2>&1 ||
    gcloud iam service-accounts create "$1" --project "$PROJECT" \
      --display-name "$2"
}
create kancode-web 'Kancode web app'
create kancode-runner 'Kancode agent runner'

for sa in "$WEB" "$RUNNER"; do
  gcloud projects add-iam-policy-binding "$FIRESTORE_PROJECT" \
    --member "serviceAccount:$sa" --role roles/datastore.user \
    --condition None --quiet >/dev/null
  # Starting and cancelling executions of the runner job only.
  gcloud run jobs add-iam-policy-binding "$JOB" --project "$PROJECT" \
    --region "$REGION" --member "serviceAccount:$sa" \
    --role roles/run.developer --quiet >/dev/null
done

gcloud storage buckets add-iam-policy-binding "gs://$BUCKET" \
  --member "serviceAccount:$WEB" --role roles/storage.objectAdmin >/dev/null
gcloud storage buckets add-iam-policy-binding "gs://$BUCKET" \
  --member "serviceAccount:$RUNNER" --role roles/storage.objectViewer >/dev/null

secret() {
  gcloud secrets add-iam-policy-binding "$1" --project "$PROJECT" \
    --member "serviceAccount:$2" --role roles/secretmanager.secretAccessor \
    --quiet >/dev/null
}
for name in KANCODE_FIREBASE_API_KEY KANCODE_FIREBASE_AUTH_DOMAIN \
  KANCODE_FIREBASE_PROJECT_ID KANCODE_FIREBASE_STORAGE_BUCKET \
  KANCODE_FIREBASE_MESSAGING_SENDER_ID KANCODE_FIREBASE_APP_ID \
  KANCODE_ALLOWED_EMAILS KANCODE_GITHUB_APP_ID \
  KANCODE_GITHUB_APP_PRIVATE_KEY KANCODE_GITHUB_APP_SLUG \
  KANCODE_GITHUB_WEBHOOK_SECRET KANCODE_VAPID_PUBLIC_KEY \
  KANCODE_VAPID_PRIVATE_KEY; do
  secret "$name" "$WEB"
done
# The runner has no GitHub App key: it gets scoped tokens from the web app.
for name in KANCODE_VAPID_PUBLIC_KEY KANCODE_VAPID_PRIVATE_KEY; do
  secret "$name" "$RUNNER"
done
# Vertex Gemini uses the service account, not an API key.
for sa in "$WEB" "$RUNNER"; do
  gcloud projects add-iam-policy-binding "$PROJECT" \
    --member "serviceAccount:$sa" --role roles/aiplatform.user \
    --condition None --quiet >/dev/null
done
for name in KANCODE_GITHUB_APP_ID KANCODE_GITHUB_APP_PRIVATE_KEY; do
  gcloud secrets remove-iam-policy-binding "$name" --project "$PROJECT" \
    --member "serviceAccount:$RUNNER" \
    --role roles/secretmanager.secretAccessor --quiet >/dev/null 2>&1 || true
done

echo "Valmis: $WEB ja $RUNNER. Seuraava deploy ottaa ne käyttöön."
