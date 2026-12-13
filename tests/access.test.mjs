import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import { CHECK_SERVICE_HOSTS, evaluateAccess } from '../extension/access.js';
import { ALL_SITES, DEFAULT_GUARDED_DOMAINS } from '../extension/config.js';

const V4 = '203.0.113.1';
const V6 = '2001:db8::1';

function fakeRequest(responses) {
  return async url => {
    const match = Object.entries(responses).find(([part]) => url.includes(part));
    if (!match) throw new Error(`нет ответа: ${url}`);
    return match[1];
  };
}

const geo = country => JSON.stringify({ country });

test('разрешает, если IPv4 не из РФ, а IPv6 в сети нет', async () => {
  const status = await evaluateAccess({}, fakeRequest({ 'ipv4.whatismyip': `${V4}\n`, 'country.is': geo('DE') }));
  assert.deepEqual(status, { allowed: true, addresses: [{ ip: V4, country: 'DE' }] });
});

test('запрещает российский IPv4', async () => {
  const status = await evaluateAccess({}, fakeRequest({ 'ipv4.whatismyip': V4, 'country.is': geo('ru') }));
  assert.equal(status.allowed, false);
});

test('запрещает, если IPv4 идёт через VPN, а IPv6 российский', async () => {
  const request = fakeRequest({ 'ipv4.whatismyip': V4, 'ipv6.whatismyip': V6, [`is/${V4}`]: geo('DE'), 'country.is/2001': geo('RU') });
  assert.equal((await evaluateAccess({}, request)).allowed, false);
});

test('запрещает, если IPv4 не определён', async () => {
  const request = fakeRequest({ 'ipv4.whatismyip': '<html>', 'ipv6.whatismyip': V6, 'country.is': geo('DE') });
  assert.equal((await evaluateAccess({}, request)).allowed, false);
});

test('запрещает, если страна не определена', async () => {
  const status = await evaluateAccess({}, fakeRequest({ 'ipv4.whatismyip': V4, 'country.is': 'не JSON' }));
  assert.deepEqual(status, { allowed: false, addresses: [{ ip: V4, country: null }] });
});

test('использует резервные сервисы', async () => {
  const request = fakeRequest({ 'ipv4.nsupdate': V4, 'ipinfo.io': geo('DE') });
  assert.equal((await evaluateAccess({}, request)).allowed, true);
});

test('берёт страну из прошлых проверок', async () => {
  assert.equal((await evaluateAccess({ [V4]: 'DE' }, fakeRequest({ 'ipv4.whatismyip': V4 }))).allowed, true);
});

async function readExtensionJson(name) {
  return JSON.parse(await readFile(new URL(`../extension/${name}`, import.meta.url)));
}

test('домены по умолчанию и сервисы проверки совпадают с host_permissions', async () => {
  const { host_permissions: permitted } = await readExtensionJson('manifest.json');
  const expected = [
    ...DEFAULT_GUARDED_DOMAINS.map(domain => `*://*.${domain}/*`),
    ...CHECK_SERVICE_HOSTS.map(host => `https://${host}/*`),
  ];
  assert.deepEqual([...permitted].sort(), expected.sort());
});

test('разрешения мониторинга совпадают в config.js и manifest.json', async () => {
  const manifest = await readExtensionJson('manifest.json');
  assert.deepEqual(manifest.optional_host_permissions, ALL_SITES.origins);
});
