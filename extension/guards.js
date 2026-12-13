import { toPattern } from './guarded-domains.js';

const GUARD_OPTIONS = { runAt: 'document_start', allFrames: true, matchOriginAsFallback: true };
const GUARD_SCRIPTS = [
  { ...GUARD_OPTIONS, id: 'guard-bridge', js: ['guard-bridge.js'], world: 'ISOLATED' },
  { ...GUARD_OPTIONS, id: 'guard-page', js: ['guard-page.js'], world: 'MAIN' },
];

// Подключает к страницам доменов скрипты, которые задерживают fetch и XHR до проверки IP
export async function registerGuards(domains) {
  await chrome.scripting.unregisterContentScripts();
  if (domains.length === 0) return;
  const matches = domains.map(toPattern);
  await chrome.scripting.registerContentScripts(GUARD_SCRIPTS.map(script => ({ ...script, matches })));
}
