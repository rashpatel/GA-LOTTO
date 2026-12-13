export type ServerHealthFetcher = (
  url: string,
  init: { signal: AbortSignal },
) => Promise<Pick<Response, "ok">>;

/**
 * Check the published invoice API without allowing a stalled request to hang
 * the status indicator indefinitely.
 */
export async function checkServerHealth(
  domain: string,
  fetcher: ServerHealthFetcher = fetch,
  timeoutMs = 5_000,
): Promise<boolean> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetcher(`https://${domain}/api/healthz`, {
      signal: controller.signal,
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}