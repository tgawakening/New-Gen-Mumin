/** Browser-resolved redirects stay on the public portal behind a reverse proxy.
 * Never derive an internal Location from Request.url: the upstream may be localhost. */
export function redirectWithinPortal(path: string, status: 303 | 307 = 303): Response {
  if (!path.startsWith("/") || path.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(path)) {
    throw new Error("A portal redirect requires a local path.");
  }
  return new Response(null, { status, headers: { Location: path, "Cache-Control": "private, no-store" } });
}
