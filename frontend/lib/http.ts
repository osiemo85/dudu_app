/**
 * Close a response body that will not be read.
 *
 * A fetch with an abort/timeout signal keeps its body stream attached to that
 * signal. If the body is left unread and the signal fires later (timeout or
 * a superseding request), the browser reports an unhandled rejection.
 */
export function discardBody(response: Response): void {
  if (response.body && !response.bodyUsed) void response.body.cancel().catch(() => {});
}
