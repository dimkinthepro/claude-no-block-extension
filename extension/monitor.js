import { MONITOR_ENABLED_KEY, monitorKey } from './config.js';

const FLUSH_DELAY_MS = 500; // запросы идут пачками, поэтому запись в хранилище откладывается
const NETWORK_PROTOCOLS = new Set(['http:', 'https:', 'ws:', 'wss:']);
const ALL_REQUESTS = { urls: ['<all_urls>'] };

// tabId → { origin, navigationId, stats: { host: { type: count } } }
const tabs = new Map();
const changedTabs = new Set();
let enabled = false;
let flushTimer = null;

const ready = restore();

// Chrome выгружает service worker при простое, поэтому состояние хранится в storage.session
async function restore() {
  const [settings, session] = await Promise.all([
    chrome.storage.local.get(MONITOR_ENABLED_KEY),
    chrome.storage.session.get(null),
  ]);
  enabled = settings[MONITOR_ENABLED_KEY] === true;
  Object.entries(session)
    .filter(([key]) => key.startsWith(monitorKey('')))
    .forEach(([key, tab]) => tabs.set(Number(key.slice(monitorKey('').length)), tab));
  syncListener();
}

async function flush() {
  flushTimer = null;
  const changes = [...changedTabs]
    .filter(tabId => tabs.has(tabId))
    .map(tabId => [monitorKey(tabId), tabs.get(tabId)]);
  changedTabs.clear();
  try {
    await chrome.storage.session.set(Object.fromEntries(changes));
  } catch (error) {
    console.error('Не удалось сохранить статистику запросов:', error);
  }
}

function markChanged(tabId) {
  changedTabs.add(tabId);
  flushTimer ??= setTimeout(flush, FLUSH_DELAY_MS);
}

function count(tabId, host, type) {
  const { stats } = tabs.get(tabId);
  stats[host] ??= {};
  stats[host][type] = (stats[host][type] ?? 0) + 1;
  markChanged(tabId);
}

// Новая страница начинает подсчёт заново; редиректы сохраняют requestId и продолжают его
function startNavigation(tabId, requestId, origin) {
  const tab = tabs.get(tabId);
  const stats = tab?.navigationId === requestId ? tab.stats : {};
  tabs.set(tabId, { origin, navigationId: requestId, stats });
}

// У запросов Service Worker нет вкладки, поэтому они относятся ко всем вкладкам того же сайта
function findTabIds({ tabId, initiator }) {
  if (tabId !== chrome.tabs.TAB_ID_NONE) return [tabId];
  return [...tabs].filter(([, { origin }]) => origin && origin === initiator).map(([id]) => id);
}

async function recordRequest(details) {
  await ready;
  if (!enabled || details.documentLifecycle === 'prerender') return;

  const { tabId, requestId, type, frameId, initiator } = details;
  const { protocol, hostname, origin } = new URL(details.url);
  const isNetworkRequest = NETWORK_PROTOCOLS.has(protocol);
  if (type === 'main_frame') {
    startNavigation(tabId, requestId, isNetworkRequest ? origin : null);
    markChanged(tabId);
  } else if (tabId !== chrome.tabs.TAB_ID_NONE && !tabs.has(tabId)) {
    // Мониторинг включили, когда страница уже была открыта
    tabs.set(tabId, { origin: frameId === 0 ? initiator : null, navigationId: null, stats: {} });
  }
  if (!isNetworkRequest) return;
  findTabIds(details).forEach(id => count(id, hostname, type));
}

function syncListener() {
  const { onBeforeRequest } = chrome.webRequest;
  if (!enabled) {
    onBeforeRequest.removeListener(recordRequest);
  } else if (!onBeforeRequest.hasListener(recordRequest)) {
    onBeforeRequest.addListener(recordRequest, ALL_REQUESTS);
  }
}

async function forgetTabs(tabIds) {
  tabIds.forEach(tabId => tabs.delete(tabId));
  await chrome.storage.session.remove(tabIds.map(monitorKey));
}

async function applySettings(changes) {
  if (!(MONITOR_ENABLED_KEY in changes)) return;
  await ready;
  enabled = changes[MONITOR_ENABLED_KEY].newValue === true;
  syncListener();
  if (!enabled) await forgetTabs([...tabs.keys()]);
}

export async function resetStats(tabId) {
  await ready;
  const tab = tabs.get(tabId);
  if (!tab) return;
  tab.stats = {};
  markChanged(tabId);
}

export function startMonitor() {
  // Chrome требует подписаться сразу при старте service worker; если мониторинг выключен,
  // restore() снимет подписку
  chrome.webRequest.onBeforeRequest.addListener(recordRequest, ALL_REQUESTS);
  chrome.storage.local.onChanged.addListener(applySettings);
  chrome.tabs.onRemoved.addListener(tabId => ready.then(() => forgetTabs([tabId])));
}
