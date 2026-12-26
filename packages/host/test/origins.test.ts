import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseNodeConfig } from '../src/node/origins.ts';

const env = {
  OA_APP_ORIGIN: 'https://app.example.com',
  OA_CONTENT_ORIGIN: 'https://{id}.content.example.net',
  OA_SIGNING_KEYS: 'a'.repeat(40),
};
const second = { appOrigin: 'https://app.example.org', contentOrigin: 'https://{id}-oa.example.net' };
const parse = (pair: unknown) => parseNodeConfig({ ...env, OA_ADDITIONAL_ORIGINS: JSON.stringify([pair]) });

test('origin pairs are explicit and unambiguous', () => {
  assert.equal(parseNodeConfig(env).additionalOrigins, undefined);
  assert.deepEqual(parse(second).additionalOrigins, [second]);
  assert.throws(() => parseNodeConfig({ ...env, OA_ADDITIONAL_ORIGINS: 'bad' }));
  for (const bad of [null, {}, { appOrigin: second.appOrigin }, { ...second, appOrigin: env.OA_APP_ORIGIN + '/' },
    { ...second, contentOrigin: env.OA_CONTENT_ORIGIN }, { ...second, appOrigin: 'http://localhost' },
    { ...second, contentOrigin: 'https://no-template.example.net' }]) assert.throws(() => parse(bad));
});

test('content cannot share a site with any app by default, including other pairs', () => {
  const crossed = { appOrigin: 'https://other.example.net', contentOrigin: 'https://{id}.content.example.org' };
  assert.throws(() => parse(crossed), /different site/);
  assert.throws(() => parse({ ...second, contentOrigin: 'https://{id}.content.example.com' }), /different site/);
  const sameSite = (appOrigin: string) => parseNodeConfig({
    ...env, OA_CONTENT_SAME_SITE: 'true', OA_ADDITIONAL_ORIGINS: JSON.stringify([{ ...crossed, appOrigin }]),
  });
  assert.equal(sameSite(crossed.appOrigin).contentSameSite, true);
  assert.throws(() => sameSite('https://art-1234567890.content.example.net'), /artifact/);
});

test('opaque pages require explicit opt-in and restrict type publishing and networking', () => {
  const settings = { ...env, OA_CONTENT_SAME_SITE: 'true', OA_CONTENT_ORIGIN: 'https://{id}-oa.example.com' };
  assert.equal(parseNodeConfig(settings).typesPublish, 'off');
  const sandbox = { ...settings, OA_PAGE_ISOLATION: 'sandbox' };
  assert.equal(parseNodeConfig(sandbox).opaquePages, true);
  assert.equal(parseNodeConfig({ ...sandbox, OA_TYPES_PUBLISH: 'members' }).typesPublish, 'admins');
  assert.equal(parseNodeConfig({ ...sandbox, OA_TYPES_PUBLISH: 'off' }).typesPublish, 'off');
  assert.throws(() => parseNodeConfig({ ...sandbox, OA_PAGE_NETWORK: 'https' }));
  assert.throws(() => parseNodeConfig({ ...sandbox, OA_PAGE_CDN_ORIGINS: 'https://cdn.example.org' }));
  assert.throws(() => parseNodeConfig({ ...sandbox, OA_PAGE_ISOLATION: 'invalid' }));
});
