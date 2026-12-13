import { evaluateAccess } from './access.js';
import {
  CHECK_MESSAGE, OPEN_PAGE_MESSAGE, RECHECK_INTERVAL_MS, RESET_MESSAGE, RETRY_INTERVAL_MS,
} from './config.js';
import { GUARDED_DOMAINS_KEY, isGuardedUrl, loadGuardedDomains, toPattern } from './guarded-domains.js';
import { registerGuards } from './guards.js';
import { resetStats, startMonitor } from './monitor.js';
import { allowNavigation, closeAccess, openAccess, revokeNavigation, setBlockedDomains } from './rules.js';

const RECHECK_ALARM = 'recheck';
const ALARM_PERIOD_MIN = 0.5; // минимум, который допускает Chrome
const COUNTRIES_KEY = 'countries';
const MIN_CHECK_GAP_MS = 500; // ограничивает частоту проверок при загрузке страницы
const BLOCKED_ERROR = 'net::ERR_BLOCKED_BY_CLIENT';

const GATE_URL = chrome.runtime.getURL('gate.html');

const CLOSED = { allowed: false, addresses: [] };

let guardedDomains = loadGuardedDomains(); // promise: список читается из хранилища
let domainsUpdate = Promise.resolve();

// Вкладки инкогнито с заблокированной страницей, которую нужно открыть после проверки
const waitingTabs = new Set();
let runningCheck = null;
let nextCheck = null;
let lastCheckStartedAt = 0;
let recheckTimer = null;

function showBadge({ allowed, addresses }) {
  const details = addresses.map(({ ip, country }) => `${ip}: ${country ?? 'страна не определена'}`);
  const title = [allowed ? 'Доступ открыт' : 'Доступ закрыт', ...details].join('\n');
  return Promise.all([
    chrome.action.setBadgeText({ text: allowed ? 'ON' : 'OFF' }),
    chrome.action.setBadgeBackgroundColor({ color: allowed ? '#188038' : '#c5221f' }),
    chrome.action.setTitle({ title }),
  ]);
}

function showIdleBadge() {
  return Promise.all([
    chrome.action.setBadgeText({ text: '' }),
    chrome.action.setTitle({ title: 'Защищаемые сайты не открыты: IP проверится при открытии' }),
  ]);
}

async function applyStatus(status) {
  await (status.allowed ? openAccess(await guardedDomains) : closeAccess());
  await showBadge(status);
}

async function runCheck() {
  try {
    const stored = await chrome.storage.session.get(COUNTRIES_KEY);
    const status = await evaluateAccess(stored[COUNTRIES_KEY]);
    await applyStatus(status);
    const known = status.addresses.filter(({ country }) => country !== null);
    await chrome.storage.session.set({
      [COUNTRIES_KEY]: Object.fromEntries(known.map(({ ip, country }) => [ip, country])),
    });
    if (status.allowed) await reopenWaitingTabs();
    return status;
  } catch (error) {
    console.error('Проверка IP не удалась, доступ закрыт:', error);
    await applyStatus(CLOSED);
    return CLOSED;
  }
}

function startCheck() {
  nextCheck = null;
  lastCheckStartedAt = Date.now();
  runningCheck = runCheck().finally(() => {
    runningCheck = null;
    scheduleRecheck();
  });
  return runningCheck;
}

// Уже идущая проверка могла узнать IP до его смены, поэтому новый вызов ждёт следующую.
// Все, кто пришёл за время одной проверки, делят следующую
function checkAccess() {
  if (!runningCheck) return startCheck();
  nextCheck ??= runningCheck.then(startCheck, startCheck);
  return nextCheck;
}

// Картинки, скрипты и запросы воркеров нельзя задержать, но они сразу запускают проверку,
// чтобы после смены IP следующие запросы были заблокированы
async function checkAfterRequest({ url }) {
  if (!isGuardedUrl(url, await guardedDomains)) return;
  if (!runningCheck && Date.now() - lastCheckStartedAt >= MIN_CHECK_GAP_MS) startCheck();
}

function scheduleRecheck() {
  clearTimeout(recheckTimer);
  recheckTimer = setTimeout(recheck, waitingTabs.size > 0 ? RETRY_INTERVAL_MS : RECHECK_INTERVAL_MS);
}

async function hasOpenPages() {
  const domains = await guardedDomains;
  if (domains.length === 0) return false;
  const [tabs, extensionPages] = await Promise.all([
    chrome.tabs.query({ url: domains.map(toPattern) }),
    chrome.runtime.getContexts({ contextTypes: ['TAB'] }),
  ]);
  return tabs.length > 0 || extensionPages.some(({ documentUrl }) => documentUrl?.startsWith(GATE_URL));
}

// Без открытых вкладок доступ закрывается: следующее открытие снова начнётся с проверки
async function recheck() {
  if (runningCheck || (await hasOpenPages())) {
    await checkAccess();
    return;
  }
  await closeAccess();
  await showIdleBadge();
}

async function openPage(tabId) {
  const status = await checkAccess();
  if (status.allowed) await allowNavigation(tabId);
  return status;
}

function showGate(tabId, url) {
  return chrome.tabs.update(tabId, { url: `${GATE_URL}#${url}` });
}

async function reopenWaitingTab(tabId) {
  try {
    await allowNavigation(tabId);
    await chrome.tabs.reload(tabId);
  } catch (error) {
    console.warn('Не удалось открыть страницу, вкладка закрыта:', tabId, error);
    await revokeNavigation(tabId);
  }
}

async function reopenWaitingTabs() {
  const tabIds = [...waitingTabs];
  waitingTabs.clear();
  await Promise.all(tabIds.map(reopenWaitingTab));
}

// Вместо ошибки Chrome показывает страницу, которая проверит IP и вернёт на исходный адрес.
// В инкогнито Chrome не открывает страницы расширений, поэтому вкладка ждёт на своём адресе
async function handleFailedNavigation({ tabId, frameId, url, error, documentLifecycle }) {
  if (frameId !== 0 || documentLifecycle === 'prerender' || !isGuardedUrl(url, await guardedDomains)) return;
  const wasAllowed = await revokeNavigation(tabId);
  if (wasAllowed || error !== BLOCKED_ERROR) return; // проверка пройдена, ошибка не наша
  const { incognito } = await chrome.tabs.get(tabId);
  if (!incognito) {
    await showGate(tabId, url);
    return;
  }
  waitingTabs.add(tabId);
  await checkAccess();
}

// Разрешение одноразовое: следующая загрузка страницы снова начнётся с проверки.
// Страница без разрешения загрузилась в обход правил (Service Worker, кэш, POST) и проверяется сразу
async function handleCommittedNavigation({ tabId, frameId, url, documentLifecycle }) {
  if (frameId !== 0 || documentLifecycle === 'prerender') return;
  if (url.startsWith(chrome.runtime.getURL(''))) return;
  waitingTabs.delete(tabId);
  const wasAllowed = await revokeNavigation(tabId);
  if (wasAllowed || !isGuardedUrl(url, await guardedDomains)) return;
  const { allowed } = await checkAccess();
  if (allowed) return;
  const { incognito } = await chrome.tabs.get(tabId);
  await (incognito ? chrome.tabs.reload(tabId) : showGate(tabId, url));
}

async function installDomains() {
  const domains = await guardedDomains;
  await setBlockedDomains(domains);
  await registerGuards(domains);
}

// Обновления идут по очереди: параллельная регистрация одних и тех же скриптов завершается ошибкой
function updateDomains() {
  domainsUpdate = domainsUpdate.then(installDomains).catch(error => {
    console.error('Не удалось применить список доменов:', error);
  });
  return domainsUpdate;
}

async function handleDomainsChange(changes) {
  if (!(GUARDED_DOMAINS_KEY in changes)) return;
  guardedDomains = loadGuardedDomains();
  await updateDomains();
  await recheck();
}

async function initialize() {
  await updateDomains();
  await applyStatus(CLOSED);
  await chrome.alarms.create(RECHECK_ALARM, { periodInMinutes: ALARM_PERIOD_MIN });
  await recheck();
}

chrome.runtime.onInstalled.addListener(initialize);
chrome.runtime.onStartup.addListener(initialize);

// Страховка на случай, если Chrome выгрузил service worker вместе с таймером
chrome.alarms.onAlarm.addListener(recheck);

// Chrome требует подписаться сразу при старте, когда список доменов ещё не прочитан,
// поэтому адреса отбирает сам обработчик
chrome.webRequest.onBeforeRequest.addListener(checkAfterRequest, { urls: ['<all_urls>'] });
chrome.storage.local.onChanged.addListener(handleDomainsChange);
chrome.tabs.onRemoved.addListener(tabId => waitingTabs.delete(tabId));
chrome.webNavigation.onErrorOccurred.addListener(handleFailedNavigation);
chrome.webNavigation.onCommitted.addListener(handleCommittedNavigation);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === RESET_MESSAGE) {
    resetStats(message.tabId);
    return false;
  }
  if (message !== CHECK_MESSAGE && message !== OPEN_PAGE_MESSAGE) return false;
  const check = message === OPEN_PAGE_MESSAGE ? openPage(sender.tab.id) : checkAccess();
  check.then(sendResponse);
  return true; // ответ придёт асинхронно
});

startMonitor();
