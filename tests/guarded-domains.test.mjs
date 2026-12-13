import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isGuardedUrl, parseDomain } from '../extension/guarded-domains.js';
import { buildAllowRules, buildBlockRules } from '../extension/rules.js';

const DOMAINS = ['claude.ai', 'claude.com'];

test('isGuardedUrl принимает только http(s)-адреса защищаемых доменов', () => {
  assert.ok(isGuardedUrl('https://claude.ai/new?q=1#x', DOMAINS));
  assert.ok(isGuardedUrl('https://docs.claude.com/', DOMAINS));
  assert.ok(!isGuardedUrl('https://notclaude.ai/', DOMAINS));
  assert.ok(!isGuardedUrl('https://claude.ai.evil.com/', DOMAINS));
  assert.ok(!isGuardedUrl('javascript://claude.ai/%0aalert(1)', DOMAINS));
  assert.ok(!isGuardedUrl('', DOMAINS));
  assert.ok(!isGuardedUrl('https://claude.ai/', []));
});

test('parseDomain приводит домен и адрес страницы к одному виду', () => {
  assert.equal(parseDomain(' Example.COM '), 'example.com');
  assert.equal(parseDomain('https://api.example.com:8080/path?q=1'), 'api.example.com');
  assert.equal(parseDomain('*.example.com'), 'example.com');
  assert.equal(parseDomain('example.com.'), 'example.com');
  assert.equal(parseDomain('пример.рф'), 'xn--e1afmkfd.xn--p1ai');
});

test('parseDomain отклоняет некорректные домены', () => {
  const invalid = ['', 'com', 'localhost', '192.168.0.1', '[::1]', 'a b.com', '*.*.com', '-a.com', 'file:///etc'];
  invalid.forEach(input => assert.equal(parseDomain(input), null, input));
});

test('правила блокируют и разрешают запросы к доменам и от них', () => {
  [buildBlockRules(DOMAINS), buildAllowRules(DOMAINS)].forEach(([toGuarded, fromGuarded]) => {
    assert.deepEqual(toGuarded.condition.requestDomains, DOMAINS);
    assert.deepEqual(fromGuarded.condition.initiatorDomains, DOMAINS);
  });
});

test('загрузка страниц блокируется, а общим разрешением открывается только для POST', () => {
  const forPages = rules => rules.filter(({ condition }) => condition.resourceTypes.includes('main_frame'));
  assert.equal(forPages(buildBlockRules(DOMAINS)).length, 1);
  assert.deepEqual(forPages(buildAllowRules(DOMAINS)).map(({ condition }) => condition.requestMethods), [['post']]);
});

test('для пустого списка доменов правил нет', () => {
  assert.deepEqual(buildBlockRules([]), []);
  assert.deepEqual(buildAllowRules([]), []);
});
