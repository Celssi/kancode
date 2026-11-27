import { errorMessage } from '@shared/errors';
import { toaster } from '@/components/ui/toaster-instance';

/** Shows a failed action as an error toast with the error's message. */
export function showError(title: string, error: unknown) {
  toaster.error({ title, description: errorMessage(error) });
}
