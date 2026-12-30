/** Emails allowed to use Kancode (NEXT_PUBLIC_ALLOWED_EMAILS, comma-separated). */
export function allowedEmails(): string[] {
  return (process.env.NEXT_PUBLIC_ALLOWED_EMAILS ?? '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export function isAllowedEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return allowedEmails().includes(email.toLowerCase());
}
