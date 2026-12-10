import { ConvexError } from "convex/values";

/** A message safe to show: the server's own wording for ConvexError, else a fallback. */
export function errorMessage(error: unknown, fallback = "Something went wrong. Please try again."): string {
  if (error instanceof ConvexError) {
    const data = error.data as { message?: unknown } | string;
    if (typeof data === "string") return data;
    if (data && typeof data.message === "string") return data.message;
  }
  if (error instanceof Error && error.message) {
    // Convex wraps server errors as "[CONVEX M(...)] [Request ID: ...] Server Error\nUncaught Error: <msg>"
    const match = error.message.match(/Uncaught Error: (.+?)(?:\n|$)/);
    if (match) return match[1];
  }
  return fallback;
}
