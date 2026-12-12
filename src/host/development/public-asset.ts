const assetHosts: Record<string, true> = {
  'web-static.kurobbs.com': true,
  'prod-alicdn-community.kurobbs.com': true,
  'static.nanoka.cc': true,
};

export function publicAsset(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const url = URL.parse(value);
  if (
    url?.protocol !== 'https:' ||
    !Object.hasOwn(assetHosts, url.hostname) ||
    url.port ||
    url.username ||
    url.password
  )
    return;
  if (url.search || url.hash || !/\.(?:webp|png|jpe?g|avif)$/i.test(url.pathname)) return;
  return url.href;
}
