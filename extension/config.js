// Действует, пока список не изменён в настройках. Должен совпадать с host_permissions в manifest.json
export const DEFAULT_GUARDED_DOMAINS = [
  'claude.ai',
  'claude.com',
  'anthropic.com',
  'claudeusercontent.com',
  'claude.site',
  'clau.de',
  'claudemcpcontent.com',
];

export const BLOCKED_COUNTRIES = ['RU'];

export const REQUEST_TIMEOUT_MS = 3_000;

// Интервал перепроверки, пока открыта хотя бы одна вкладка защищаемого домена
export const RECHECK_INTERVAL_MS = 10_000;

// Интервал перепроверки, пока заблокированная страница ждёт подходящего IP
export const RETRY_INTERVAL_MS = 3_000;

export const CHECK_MESSAGE = 'check-access';
export const OPEN_PAGE_MESSAGE = 'open-page';
export const RESET_MESSAGE = 'reset-stats';

export const MONITOR_ENABLED_KEY = 'monitorEnabled';

// Шаблон *:// охватывает только http и https, WebSocket указывается отдельно.
// Список должен совпадать с optional_host_permissions в manifest.json
export const ALL_SITES = { origins: ['*://*/*', 'ws://*/*', 'wss://*/*'] };

export const monitorKey = tabId => `monitor:${tabId}`;
