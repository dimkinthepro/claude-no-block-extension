// Связывает guard-page.js с service worker: у кода в контексте страницы нет доступа к chrome.runtime
(() => {
  // Значения совпадают с guard-page.js и config.js: content scripts не поддерживают import
  const CHECK_EVENT = 'claude-guard:check';
  const RESULT_EVENT = 'claude-guard:result';
  const CHECK_MESSAGE = 'check-access';

  async function isAllowed() {
    try {
      const { allowed } = await chrome.runtime.sendMessage(CHECK_MESSAGE);
      return allowed;
    } catch (error) {
      console.error('[claude-no-block] проверка не выполнена, обновите страницу:', error);
      return false;
    }
  }

  window.addEventListener(CHECK_EVENT, async ({ detail: requestId }) => {
    const detail = await isAllowed();
    window.dispatchEvent(new CustomEvent(`${RESULT_EVENT}:${requestId}`, { detail }));
  });
})();
