/** Errors that are safe to show to the client (message is user-facing). */
export class AppError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "UNAUTHENTICATED"
      | "FORBIDDEN"
      | "NOT_FOUND"
      | "VALIDATION"
      | "CONFLICT"
      | "RATE_LIMITED" = "VALIDATION",
  ) {
    super(message);
    this.name = "AppError";
  }
}

/** Result envelope returned by every server action. */
export type ActionResult<T = undefined> =
  | ({ ok: true } & (T extends undefined ? { data?: undefined } : { data: T }))
  | { ok: false; error: string; code?: AppError["code"] };
