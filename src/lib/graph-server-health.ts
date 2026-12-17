/**
 * Shared graph-server address matching for the FCT proxy and browser health gate.
 * An inferred HTTPS address may be used as HTTP, but an explicitly registered
 * HTTPS endpoint must never silently authorize another scheme or host.
 */
export function graphServerUrlMatches(configured: string, actual: string, schemeInferred = false): boolean {
  const normalize = (input: string): URL | null => {
    try {
      const url = new URL(input);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) return null;
      url.pathname = url.pathname.replace(/\/+$/, '') || '/';
      return url;
    } catch { return null; }
  };
  const registered = normalize(configured);
  const requested = normalize(actual);
  if (!registered || !requested) return false;
  if (registered.host !== requested.host || registered.pathname !== requested.pathname) return false;
  if (registered.protocol !== requested.protocol &&
      !(schemeInferred && ((registered.protocol === 'https:' && requested.protocol === 'http:') ||
        (registered.protocol === 'http:' && requested.protocol === 'https:')))) return false;
  // Hydra URL-template expansion may append parameters to the selected
  // endpoint. Preserve any query constraints registered on the base URL,
  // while allowing additional template parameters such as timeout.
  for (const [name, value] of registered.searchParams) {
    if (!requested.searchParams.getAll(name).includes(value)) return false;
  }
  return true;
}
