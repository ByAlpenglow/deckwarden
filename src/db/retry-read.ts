// postgres.js sets code on the socket error. Drizzle wraps it in a query
// error with cause. Never match message text, SQL errors or timeouts.
function disconnected(error: unknown): boolean {
  if (!(error instanceof Error) || !("code" in error)) return false;
  return (
    error.code === "CONNECTION_CLOSED" || error.code === "ECONNRESET" || error.code === "EPIPE"
  );
}

/**
 * Only for idempotent SELECTs outside transactions. Construct a fresh query
 * inside the callback so the driver can reconnect. Keep this inside any
 * React cache boundary, which would otherwise replay the rejected promise.
 */
export async function retryRead<T>(read: () => PromiseLike<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (!disconnected(error) && !(error instanceof Error && disconnected(error.cause))) throw error;
    return read();
  }
}
