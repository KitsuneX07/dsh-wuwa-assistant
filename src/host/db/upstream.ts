/** Public read-only endpoints for the Nanoka CDN and the Chinese WuWa wiki. */

export const NANOKA = 'https://static.nanoka.cc';
export const MANIFEST_URL = `${NANOKA}/manifest.json`;
export const WIKI_ORIGIN = 'https://wutheringwaves.fandom.com';
export const WIKI_API = `${WIKI_ORIGIN}/zh/api.php`;

const REQUEST_TIMEOUT = 20_000;

export type FetchLike = (
  input: string,
  init: { signal: AbortSignal; headers: Record<string, string> },
) => Promise<Response>;

export interface HttpResult {
  status: number;
  body?: string;
  etag?: string;
  lastModified?: string;
}

export interface Manifest {
  live: string;
  latest: string;
  available: string[];
}

export interface IndexEntry {
  id: string;
  name?: string;
  data: unknown;
}

/** Read one public endpoint, forwarding the caller's cancellation. */
export async function request(
  url: string,
  options: { signal: AbortSignal; fetch?: FetchLike; headers?: Record<string, string> },
): Promise<HttpResult> {
  const doFetch = options.fetch ?? (globalThis.fetch as unknown as FetchLike);
  const signal = AbortSignal.any([options.signal, AbortSignal.timeout(REQUEST_TIMEOUT)]);
  const response = await doFetch(url, { signal, headers: { accept: 'application/json', ...options.headers } });
  const result: HttpResult = { status: response.status };
  const etag = response.headers.get('etag');
  const lastModified = response.headers.get('last-modified');
  if (etag) result.etag = etag;
  if (lastModified) result.lastModified = lastModified;
  if (response.status === 200) result.body = await response.text();
  else await response.body?.cancel();
  return result;
}

export function readManifest(body: string): Manifest | undefined {
  const parsed: unknown = JSON.parse(body);
  const ww = (parsed as { ww?: Record<string, unknown> } | null)?.ww;
  const live = ww?.live;
  const latest = ww?.latest;
  const available = ww?.available;
  if (typeof live !== 'string' || typeof latest !== 'string' || !Array.isArray(available)) return undefined;
  return { live, latest, available: available.filter((item): item is string => typeof item === 'string') };
}

/** Pick the concrete CDN version for the model's version request. */
export function resolveVersion(manifest: Manifest, requested: string): string | undefined {
  if (requested === 'live') return manifest.live;
  if (requested === 'latest') return manifest.latest;
  if (manifest.available.includes(requested)) return requested;
}

export function indexUrl(version: string, kind: string): string {
  return `${NANOKA}/ww/${version}/${kind}.json`;
}

export function detailUrl(version: string, lang: string, kind: string, id: string): string {
  return `${NANOKA}/ww/${version}/${lang}/${kind}/${id}.json`;
}

export function collectionUrl(version: string, lang: string, kind: string): string {
  if (kind === 'diff') return `${NANOKA}/ww/${version}/diff/${lang}.json`;
  const file = kind === 'achievement' ? 'achievement/achievement' : kind === 'item' ? 'item_all' : kind;
  return `${NANOKA}/ww/${version}/${lang}/${file}.json`;
}

/** Index entries name an entity in every language; prefer the requested one. */
export function readIndexEntry(raw: unknown, lang: string): { name?: string } {
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : undefined;
  if (typeof record?.name === 'string') return { name: record.name };
  const entry = (record?.name as Record<string, unknown> | undefined) ?? record;
  for (const key of [lang, 'zh', 'en']) {
    const value = entry?.[key];
    if (typeof value === 'string' && value.trim()) return { name: value };
  }
  return {};
}

export function readDetailName(raw: unknown): { name?: string } {
  const name = (raw as { name?: unknown } | null)?.name;
  return typeof name === 'string' && name.trim() ? { name } : {};
}

export function wikiPageUrl(lang: string, title: string): string {
  return `${WIKI_ORIGIN}/${lang}/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`;
}

export function wikiRevisionsUrl(lang: string, title: string): string {
  const query = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    redirects: '1',
    prop: 'revisions',
    rvprop: 'ids|timestamp|content',
    rvslots: 'main',
    titles: title,
  });
  return `${WIKI_ORIGIN}/${lang}/api.php?${query}`;
}

export function wikiSearchUrl(lang: string, text: string, limit: number): string {
  const query = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    list: 'search',
    srsearch: text,
    srlimit: String(limit),
  });
  return `${WIKI_ORIGIN}/${lang}/api.php?${query}`;
}

export interface WikiPage {
  title: string;
  pageid?: number;
  revision?: string;
  revisionAt?: string;
  wikitext?: string;
}

/** Read one revisions response; `missing` means the title does not exist. */
export function readWikiPage(body: string): WikiPage | undefined {
  const parsed: unknown = JSON.parse(body);
  const pages = (parsed as { query?: { pages?: unknown } } | null)?.query?.pages;
  const page = Array.isArray(pages) ? (pages[0] as Record<string, unknown> | undefined) : undefined;
  if (!page || page.missing === true || typeof page.title !== 'string') return;
  const revision = Array.isArray(page.revisions) ? (page.revisions[0] as Record<string, unknown>) : undefined;
  const slot = (revision?.slots as Record<string, unknown> | undefined)?.main as Record<string, unknown> | undefined;
  const page_: WikiPage = { title: page.title };
  if (typeof page.pageid === 'number') page_.pageid = page.pageid;
  if (typeof revision?.revid === 'number') page_.revision = String(revision.revid);
  if (typeof revision?.timestamp === 'string') page_.revisionAt = revision.timestamp;
  const wikitext = slot?.content ?? slot?.['*'];
  if (typeof wikitext === 'string') page_.wikitext = wikitext;
  return page_;
}

/** Read the search result titles of one full-text search. */
export function readWikiSearch(body: string): string[] {
  const parsed: unknown = JSON.parse(body);
  const hits = (parsed as { query?: { search?: unknown } } | null)?.query?.search;
  if (!Array.isArray(hits)) return [];
  return hits
    .map(hit => (hit as { title?: unknown }).title)
    .filter((title): title is string => typeof title === 'string' && title.length > 0);
}
