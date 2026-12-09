/**
 * The environment for processes the agent controls: the agent session and
 * the project's own commands. They run untrusted input (ticket text, repo
 * content, PR comments), so the runner's own secrets stay out. The runner
 * reads them in-process; the agent only needs its model credentials.
 */

/** Runner secrets by name. */
const DENIED = new Set([
  'GITHUB_APP_ID',
  'GITHUB_APP_PRIVATE_KEY',
  'GITHUB_APP_SLUG',
  'GITHUB_WEBHOOK_SECRET',
  'GOOGLE_APPLICATION_CREDENTIALS',
  'FIREBASE_SERVICE_ACCOUNT',
  // The run's own key to the web app's token endpoint.
  'KANCODE_RUNNER_SECRET',
]);

/** Anything that looks like a secret, whatever its name. */
const SECRET_PATTERN = /PRIVATE_KEY|SECRET|PASSWORD|CREDENTIALS|^VAPID_/i;

/** Model credentials the agent session itself needs. */
const ALLOWED_SECRETS = new Set(['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN']);

/** `env` without the runner's secrets. Pure. */
export function agentEnv(
  env: Record<string, string | undefined>
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) continue;
    if (DENIED.has(name)) continue;
    if (SECRET_PATTERN.test(name) && !ALLOWED_SECRETS.has(name)) continue;
    out[name] = value;
  }
  return out;
}
