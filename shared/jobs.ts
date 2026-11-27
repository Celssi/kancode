import { JobsClient } from '@google-cloud/run';

const PROJECT = process.env.RUNNER_PROJECT_ID || 'celssi';
const REGION = process.env.RUNNER_REGION || 'europe-north1';
const JOB = process.env.RUNNER_JOB || 'kancode-runner';

let client: JobsClient | null = null;

/**
 * Starts one execution of the runner job for a run. Returns as soon as
 * Cloud Run accepts it; the runner reports progress through Firestore.
 */
export async function startRunnerJob(runId: string): Promise<string | null> {
  client ??= new JobsClient();
  const [operation] = await client.runJob({
    name: `projects/${PROJECT}/locations/${REGION}/jobs/${JOB}`,
    overrides: {
      containerOverrides: [{ env: [{ name: 'RUN_ID', value: runId }] }],
    },
  });
  const metadata = operation.metadata as { name?: string } | undefined;
  return metadata?.name ?? null;
}
