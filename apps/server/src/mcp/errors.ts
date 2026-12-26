import { z } from "zod";
import { ApiError } from "../errors";
export function structuredError(error: unknown) {
  const status =
    error instanceof ApiError
      ? error.status
      : error instanceof z.ZodError
        ? 400
        : 500;
  return {
    code:
      (
        {
          400: "VALIDATION_ERROR",
          401: "UNAUTHORIZED",
          403: "FORBIDDEN",
          404: "NOT_FOUND",
          405: "METHOD_NOT_ALLOWED",
          409: "CONFLICT",
          413: "PAYLOAD_TOO_LARGE",
          415: "UNSUPPORTED_MEDIA_TYPE",
          429: "RATE_LIMITED",
        } as Record<number, string>
      )[status] ?? "INTERNAL_ERROR",
    status,
    message:
      status === 500
        ? "An internal error occurred."
        : error instanceof Error
          ? error.message
          : "Request failed.",
    retryable: status === 429 || status >= 500,
  };
}
