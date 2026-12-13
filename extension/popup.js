import { ALL_SITES, CHECK_MESSAGE, MONITOR_ENABLED_KEY, RESET_MESSAGE, monitorKey } from './config.js';
import { buildRows, formatTypes, rootDomain, toCsv } from './domains.js';

const COPY_FEEDBACK_MS = 1_500;

const element = id => document.getElementById(id);
const enabledInput = element('enabled');
const groupedInput = element('grouped');
const thirdPartyInput = element('third-party');
const copyButton = element('copy');

const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const statsKey = monitorKey(tab.id);
const expandedHosts = new Set();
let stats = {};
let pageHost = '';

async function showAccess() {
  element('access').textContent = await chrome.action.getTitle({});
}

async function checkAccess() {
  element('check').disabled = true;
  try {
    await chrome.runtime.sendMessage(CHECK_MESSAGE);
    await showAccess();
  } catch (error) {
    console.error('Не удалось выполнить проверку:', error);
    element('access').textContent = 'Не удалось выполнить проверку IP';
  }
  element('check').disabled = false;
}

function createCell(className, content) {
  const cell = document.createElement('td');
  cell.className = className;
  cell.append(content);
  return cell;
}

function createToggle({ host, hosts }) {
  const expanded = expandedHosts.has(host);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'toggle';
  button.ariaExpanded = String(expanded);
  button.textContent = `${expanded ? '▾' : '▸'} ${host} · поддоменов: ${hosts.length}`;
  button.addEventListener('click', () => {
    if (!expandedHosts.delete(host)) expandedHosts.add(host);
    renderRows();
  });
  return button;
}

function createRow(row, nested = false) {
  const line = document.createElement('tr');
  line.classList.toggle('first-party', rootDomain(row.host) === rootDomain(pageHost));
  line.classList.toggle('nested', nested);
  line.append(
    createCell('host', row.hosts.length > 0 ? createToggle(row) : row.host),
    createCell('total', String(row.total)),
    createCell('types', formatTypes(row.types)),
  );
  return line;
}

function renderRows() {
  const rows = buildRows(stats, {
    grouped: groupedInput.checked,
    thirdPartyOnly: thirdPartyInput.checked,
    pageHost,
  });
  const lines = rows.flatMap(row => [
    createRow(row),
    ...(expandedHosts.has(row.host) ? row.hosts.map(host => createRow(host, true)) : []),
  ]);
  element('rows').replaceChildren(...lines);
  element('empty').hidden = rows.length > 0;
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  element('summary').textContent = enabledInput.checked ? `доменов: ${rows.length}, запросов: ${total}` : '';
}

function applyStats(monitoredTab) {
  stats = monitoredTab?.stats ?? {};
  pageHost = monitoredTab?.origin ? new URL(monitoredTab.origin).hostname : '';
  renderRows();
}

// Разрешение на все сайты нужно только мониторингу, поэтому запрашивается при включении
async function showMonitor() {
  const [settings, permitted, session] = await Promise.all([
    chrome.storage.local.get(MONITOR_ENABLED_KEY),
    chrome.permissions.contains(ALL_SITES),
    chrome.storage.session.get(statsKey),
  ]);
  enabledInput.checked = settings[MONITOR_ENABLED_KEY] === true && permitted;
  element('monitor').hidden = !enabledInput.checked;
  applyStats(session[statsKey]);
}

async function toggleMonitor() {
  // Настройка сохраняется до запроса: окно разрешения может закрыть этот popup
  const saved = chrome.storage.local.set({ [MONITOR_ENABLED_KEY]: enabledInput.checked });
  if (enabledInput.checked && !(await chrome.permissions.request(ALL_SITES))) {
    await saved;
    await chrome.storage.local.set({ [MONITOR_ENABLED_KEY]: false });
  }
  await saved;
  await showMonitor();
}

async function copyCsv() {
  const label = copyButton.textContent;
  try {
    await navigator.clipboard.writeText(toCsv(stats));
    copyButton.textContent = 'Скопировано';
  } catch (error) {
    console.error('Не удалось скопировать CSV:', error);
    copyButton.textContent = 'Не удалось скопировать';
  }
  copyButton.disabled = true;
  setTimeout(() => {
    copyButton.textContent = label;
    copyButton.disabled = false;
  }, COPY_FEEDBACK_MS);
}

element('check').addEventListener('click', checkAccess);
element('options').addEventListener('click', () => chrome.runtime.openOptionsPage());
enabledInput.addEventListener('change', toggleMonitor);
groupedInput.addEventListener('change', renderRows);
thirdPartyInput.addEventListener('change', renderRows);
copyButton.addEventListener('click', copyCsv);
element('reset').addEventListener('click', () =>
  chrome.runtime.sendMessage({ type: RESET_MESSAGE, tabId: tab.id }),
);
chrome.storage.session.onChanged.addListener(changes => {
  if (statsKey in changes) applyStats(changes[statsKey].newValue);
});

await Promise.all([showAccess(), showMonitor()]);
