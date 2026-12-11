import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cachedImage, disposeImageCache, peekCachedImage } from '../src/client/image-cache.ts';

test('reuses a portrait from Cache Storage after the memory layer is released', async () => {
  const buckets = new Map<string, Map<string, Response>>();
  const cachesMock = {
    async open(name: string) {
      let bucket = buckets.get(name);
      if (!bucket) {
        bucket = new Map();
        buckets.set(name, bucket);
      }
      return {
        async match(url: string) {
          return bucket?.get(url)?.clone();
        },
        async put(url: string, response: Response) {
          bucket?.set(url, response.clone());
        },
      };
    },
    async keys() {
      return [...buckets.keys()];
    },
    async delete(name: string) {
      return buckets.delete(name);
    },
  };
  Object.defineProperty(globalThis, 'caches', { value: cachesMock, configurable: true });

  const originalFetch = globalThis.fetch;
  let fetches = 0;
  globalThis.fetch = async () => {
    fetches += 1;
    return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
  };

  try {
    const source = 'https://example.test/portrait.webp';
    const first = await cachedImage(source, '3.8');
    assert.match(first, /^blob:/);
    assert.equal(fetches, 1);
    assert.equal(peekCachedImage(source, '3.8'), first);

    disposeImageCache();
    assert.equal(peekCachedImage(source, '3.8'), undefined);

    const second = await cachedImage(source, '3.8');
    assert.match(second, /^blob:/);
    assert.equal(fetches, 1, 'the persistent cache supplies the image');
  } finally {
    globalThis.fetch = originalFetch;
    Reflect.deleteProperty(globalThis, 'caches');
    disposeImageCache();
  }
});
