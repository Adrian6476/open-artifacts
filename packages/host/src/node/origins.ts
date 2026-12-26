import { AsyncLocalStorage } from 'node:async_hooks';
import { ConfigError, parseConfig, validateOriginPair } from '../core/config.ts';
import type { HostConfig } from '../core/types.ts';

type Pair = Pick<HostConfig, 'appOrigin' | 'contentOrigin'>;

/** Node entry points share the normal configuration parser and a single catalog. */
export function parseNodeConfig(env: Record<string, string | undefined>): HostConfig {
  const primary = parseConfig(env);
  const mode = env.OA_PAGE_ISOLATION?.trim() || 'default';
  if (mode !== 'default' && mode !== 'sandbox') throw new ConfigError('OA_PAGE_ISOLATION', 'expected default or sandbox.');
  if (mode === 'sandbox') {
    if ((env.OA_PAGE_NETWORK && env.OA_PAGE_NETWORK !== 'self') || primary.pageCdnOrigins?.length) {
      throw new ConfigError('OA_PAGE_ISOLATION', 'sandbox requires self networking and no CDN origins.');
    }
    primary.opaquePages = true;
    primary.typesPublish = env.OA_TYPES_PUBLISH?.trim().toLowerCase() === 'off' ? 'off' : 'admins';
  }
  const raw = env.OA_ADDITIONAL_ORIGINS?.trim();
  if (!raw) return primary;
  const invalid = (message: string) => new ConfigError('OA_ADDITIONAL_ORIGINS', message);
  let entries: unknown;
  try {
    entries = JSON.parse(raw);
  } catch {
    throw invalid('expected a JSON array of {appOrigin, contentOrigin} pairs.');
  }
  if (!Array.isArray(entries)) throw invalid('expected an array.');
  const pairs: Pair[] = [primary];
  for (const entry of entries) {
    if (!entry || typeof entry.appOrigin !== 'string' || !entry.appOrigin.trim() ||
        typeof entry.contentOrigin !== 'string' || !entry.contentOrigin.trim() ||
        Object.keys(entry).length !== 2) throw invalid('each pair needs exactly appOrigin and contentOrigin.');
    const { appOrigin, contentOrigin } = parseConfig({
      ...env, OA_APP_ORIGIN: entry.appOrigin, OA_CONTENT_ORIGIN: entry.contentOrigin,
    });
    if (pairs.some((p) => new URL(p.appOrigin).hostname === new URL(appOrigin).hostname || p.contentOrigin === contentOrigin)) {
      throw invalid('give each entry a distinct app hostname and content template.');
    }
    pairs.push({ appOrigin, contentOrigin });
  }
  // A page can set parent-domain cookies even for a different entry point.
  for (const app of pairs) {
    for (const content of pairs) {
      if (pairs.length > 1 && (!app.appOrigin.startsWith('https://') || !content.contentOrigin.startsWith('https://'))) {
        throw invalid('multiple entry points require HTTPS.');
      }
      validateOriginPair(app.appOrigin, content.contentOrigin, !!primary.contentSameSite);
    }
  }
  return { ...primary, additionalOrigins: pairs.slice(1) };
}

/** One room per artifact across all entry points. Never change a process-wide origin on a request. */
export function roomOrigins(primary: HostConfig) {
  const current = new AsyncLocalStorage<Pair>();
  const config: HostConfig = {
    ...primary,
    get appOrigin() { return (current.getStore() ?? primary).appOrigin; },
    get contentOrigin() { return (current.getStore() ?? primary).contentOrigin; },
  };
  return { config, run: <T>(pair: Pair, fn: () => T): T => current.run(pair, fn) };
}
