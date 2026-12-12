/**
 * Remote artwork cache for the panel's portraits.
 *
 * The CDN only advertises `max-age=120`, so a portrait that is no longer in the browser's HTTP
 * cache has to be revalidated or downloaded again. This cache keeps the decoded source in Cache
 * Storage for the lifetime of the game data version, and keeps one blob URL per image in memory
 * so remounting the panel can reuse the same decoded resource.
 */

const cachePrefix = '@kitsunex07/dsh-wuwa-assistant/portraits-v1';

/** One blob URL per `version:source`; cleared when the plugin is disposed. */
const memory = new Map<string, string>();
/** In-flight loads keyed like `memory`, so a prefetch and a panel mount share one request. */
const pending = new Map<string, Promise<string>>();
/** The version whose old cache buckets were already removed. */
let cleanedVersion: string | undefined;

function cacheName(version?: string): string {
  return version ? `${cachePrefix}:${version}` : cachePrefix;
}

function keyFor(source: string, version?: string): string {
  return `${version ?? ''}:${source}`;
}

async function openCache(version?: string): Promise<Cache | undefined> {
  if (typeof caches === 'undefined') return undefined;
  const name = cacheName(version);
  if (version && cleanedVersion !== version) {
    cleanedVersion = version;
    try {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter(candidate => candidate.startsWith(cachePrefix) && candidate !== name)
          .map(candidate => caches.delete(candidate)),
      );
    } catch {
      // Cleanup is optional; the current cache still works.
    }
  }
  try {
    return await caches.open(name);
  } catch {
    return undefined;
  }
}

/** A blob URL already loaded in this session, if any. */
export function peekCachedImage(source: string | undefined, version?: string): string | undefined {
  return source ? memory.get(keyFor(source, version)) : undefined;
}

async function load(source: string, version?: string): Promise<string> {
  const key = keyFor(source, version);
  const cached = memory.get(key);
  if (cached) return cached;

  const cache = await openCache(version);
  if (cache) {
    try {
      const hit = await cache.match(source);
      if (hit) {
        const url = URL.createObjectURL(await hit.blob());
        memory.set(key, url);
        return url;
      }
    } catch {
      // A broken cache entry costs one fetch, not the image.
    }
  }

  const response = await fetch(source, { mode: 'cors', credentials: 'omit' });
  if (!response.ok) throw new Error(`portrait ${response.status}`);
  // Clone before reading the body, so the cache can store a copy while the panel gets the blob.
  const copy = cache ? response.clone() : undefined;
  const url = URL.createObjectURL(await response.blob());
  memory.set(key, url);
  if (cache && copy) {
    try {
      await cache.put(source, copy);
    } catch {
      // Quota or a private-mode cache only costs the next request.
    }
  }
  return url;
}

/**
 * Resolve one portrait to a blob URL, filling the persistent and memory caches.
 * Returns the original URL when Cache Storage is unavailable or the fetch fails.
 */
export function cachedImage(source: string, version?: string): Promise<string> {
  const key = keyFor(source, version);
  const loaded = memory.get(key);
  if (loaded) return Promise.resolve(loaded);
  const active = pending.get(key);
  if (active) return active;

  const request = load(source, version)
    .catch(() => source)
    .finally(() => {
      pending.delete(key);
    });
  pending.set(key, request);
  return request;
}

/** Start loading a portrait without waiting for it; safe to call on hover or focus. */
export function warmImage(source: string, version?: string): void {
  if (memory.has(keyFor(source, version))) return;
  void cachedImage(source, version);
}

/** Release every blob URL; the persistent cache remains for the next session. */
export function disposeImageCache(): void {
  for (const url of memory.values()) URL.revokeObjectURL(url);
  memory.clear();
  pending.clear();
}
