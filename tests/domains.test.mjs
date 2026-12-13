import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildRows, rootDomain, toCsv } from '../extension/domains.js';

const STATS = {
  'claude.ai': { main_frame: 1 },
  'a.claude.ai': { script: 2, image: 1 },
  'cdn.other.co.uk': { script: 5 },
};
const OPTIONS = { grouped: true, thirdPartyOnly: false, pageHost: 'claude.ai' };

test('rootDomain учитывает составные суффиксы, IP и короткие имена', () => {
  assert.equal(rootDomain('a.b.example.com'), 'example.com');
  assert.equal(rootDomain('a.example.co.uk'), 'example.co.uk');
  assert.equal(rootDomain('localhost'), 'localhost');
  assert.equal(rootDomain('192.168.0.1'), '192.168.0.1');
  assert.equal(rootDomain('[::1]'), '[::1]');
});

test('группирует поддомены и складывает типы', () => {
  const rows = buildRows(STATS, OPTIONS);
  assert.deepEqual(rows.map(({ host, total }) => [host, total]), [['cdn.other.co.uk', 5], ['claude.ai', 4]]);
  assert.deepEqual(rows[1].types, { script: 2, image: 1, main_frame: 1 });
  assert.deepEqual(rows[1].hosts.map(({ host }) => host), ['a.claude.ai', 'claude.ai']);
});

test('без группировки показывает каждый хост', () => {
  assert.equal(buildRows(STATS, { ...OPTIONS, grouped: false }).length, 3);
});

test('оставляет только сторонние домены', () => {
  const rows = buildRows(STATS, { ...OPTIONS, thirdPartyOnly: true });
  assert.deepEqual(rows.map(({ host }) => host), ['cdn.other.co.uk']);
});

test('toCsv выводит строку на каждый хост', () => {
  assert.equal(
    toCsv(STATS),
    'domain,host,count,types\n' +
      'other.co.uk,cdn.other.co.uk,5,script:5\n' +
      'claude.ai,a.claude.ai,3,script:2 image:1\n' +
      'claude.ai,claude.ai,1,main_frame:1',
  );
});
