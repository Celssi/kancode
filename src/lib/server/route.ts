import type { z } from 'zod';
import { HttpError } from '@shared/errors';
import { allowedUser } from '@/lib/server/auth';

type Params = Record<string, string>;

interface RouteContext<P extends Params, B> {
  request: Request;
  params: P;
  body: B;
}

/** A JSON error response: `{ error }` with the given status. */
export function jsonError(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/**
 * Wraps an API route handler:
 * - `auth` (default true): only the signed-in, allow-listed user gets in.
 * - `body`: the JSON body is parsed and validated with this schema.
 * - Throw `HttpError` for an expected failure (its status and message are
 *   returned); anything else is logged and answered with a 500.
 * - Return a `Response`, or any other value to send it as JSON.
 */
export function route<P extends Params = Params, B = undefined>(
  options: { auth?: boolean; body?: z.ZodType<B> },
  handler: (ctx: RouteContext<P, B>) => Promise<unknown>
) {
  return async (
    request: Request,
    ctx: { params: Promise<P> }
  ): Promise<Response> => {
    try {
      if (options.auth !== false && !(await allowedUser(request))) {
        return jsonError(401, 'Kirjaudu sisään.');
      }
      let body = undefined as B;
      if (options.body) {
        const parsed = options.body.safeParse(
          await request.json().catch(() => null)
        );
        if (!parsed.success) return jsonError(400, 'Virheellinen pyyntö.');
        body = parsed.data;
      }
      const params = (await ctx.params) ?? ({} as P);
      const result = await handler({ request, params, body });
      return result instanceof Response ? result : Response.json(result);
    } catch (error) {
      if (error instanceof HttpError) {
        return jsonError(error.status, error.message);
      }
      console.error(
        `${request.method} ${new URL(request.url).pathname}`,
        error
      );
      return jsonError(500, 'Palvelinvirhe. Yritä uudelleen.');
    }
  };
}
