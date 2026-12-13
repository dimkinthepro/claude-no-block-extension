const ALLOW = { priority: 2, action: { type: 'allow' } }; // приоритет выше, чем у блокировки
const BLOCK = { priority: 1, action: { type: 'block' } };
const REQUEST_RULE_ID = 1;
const INITIATOR_RULE_ID = 2;
const POST_NAVIGATION_RULE_ID = 100;
const TAB_RULE_ID_OFFSET = 1_000;

const SUBRESOURCE_TYPES = [
  'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest', 'ping',
  'csp_report', 'media', 'websocket', 'webtransport', 'webbundle', 'other',
];

const tabRuleId = tabId => TAB_RULE_ID_OFFSET + tabId;

export function buildBlockRules(domains) {
  if (domains.length === 0) return []; // Chrome не принимает правила с пустым списком доменов
  return [
    {
      ...BLOCK,
      id: REQUEST_RULE_ID,
      condition: { requestDomains: domains, resourceTypes: ['main_frame', ...SUBRESOURCE_TYPES] },
    },
    {
      ...BLOCK,
      id: INITIATOR_RULE_ID,
      condition: { initiatorDomains: domains, resourceTypes: SUBRESOURCE_TYPES },
    },
  ];
}

export function buildAllowRules(domains) {
  if (domains.length === 0) return [];
  return [
    { ...ALLOW, id: REQUEST_RULE_ID, condition: { requestDomains: domains, resourceTypes: SUBRESOURCE_TYPES } },
    { ...ALLOW, id: INITIATOR_RULE_ID, condition: { initiatorDomains: domains, resourceTypes: SUBRESOURCE_TYPES } },
    // Страница проверки не может повторить POST, поэтому отправка форм идёт по последней проверке
    {
      ...ALLOW,
      id: POST_NAVIGATION_RULE_ID,
      condition: { requestDomains: domains, resourceTypes: ['main_frame'], requestMethods: ['post'] },
    },
  ];
}

// Блокировка хранится в динамических правилах и действует сразу при запуске браузера
export async function setBlockedDomains(domains) {
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [REQUEST_RULE_ID, INITIATOR_RULE_ID],
    addRules: buildBlockRules(domains),
  });
}

// Разрешения хранятся в сессионных правилах и пропадают при закрытии браузера.
// Загрузка страниц сюда не входит: она каждый раз разрешается через allowNavigation
export async function openAccess(domains) {
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [REQUEST_RULE_ID, INITIATOR_RULE_ID, POST_NAVIGATION_RULE_ID],
    addRules: buildAllowRules(domains),
  });
}

export async function closeAccess() {
  const installed = await chrome.declarativeNetRequest.getSessionRules();
  await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: installed.map(({ id }) => id) });
}

// Разрешает вкладке одну загрузку страницы
export async function allowNavigation(tabId) {
  const id = tabRuleId(tabId);
  const condition = { tabIds: [tabId], resourceTypes: ['main_frame'] };
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [id],
    addRules: [{ ...ALLOW, id, condition }],
  });
}

// Возвращает true, если у вкладки было разрешение
export async function revokeNavigation(tabId) {
  const id = tabRuleId(tabId);
  const installed = await chrome.declarativeNetRequest.getSessionRules();
  if (!installed.some(rule => rule.id === id)) return false;
  await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [id] });
  return true;
}
