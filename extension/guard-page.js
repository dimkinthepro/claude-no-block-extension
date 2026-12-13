// Выполняется в контексте страницы: задерживает fetch и XHR до завершения проверки IP
// и отключает Service Worker сайта
(() => {
  const CHECK_EVENT = 'claude-guard:check';
  const RESULT_EVENT = 'claude-guard:result';
  const BLOCKED_TEXT = '[claude-no-block] запрос заблокирован';

  let lastRequestId = 0;

  function checkIp() {
    return new Promise(resolve => {
      lastRequestId += 1;
      window.addEventListener(`${RESULT_EVENT}:${lastRequestId}`, ({ detail }) => resolve(detail === true), { once: true });
      window.dispatchEvent(new CustomEvent(CHECK_EVENT, { detail: lastRequestId }));
    });
  }

  const originalFetch = window.fetch;
  window.fetch = async function fetch(...args) {
    if (!(await checkIp())) throw new TypeError(BLOCKED_TEXT);
    return originalFetch.apply(window, args);
  };

  const { open: originalOpen, send: originalSend } = XMLHttpRequest.prototype;
  const syncRequests = new WeakSet();

  XMLHttpRequest.prototype.open = function open(...args) {
    const isSync = args.length > 2 && !args[2];
    if (isSync) syncRequests.add(this);
    else syncRequests.delete(this);
    return originalOpen.apply(this, args);
  };

  XMLHttpRequest.prototype.send = function send(body) {
    // Синхронный запрос не может ждать, его ограничивают только правила блокировки
    if (syncRequests.has(this) || this.readyState !== XMLHttpRequest.OPENED) {
      originalSend.call(this, body);
      return;
    }
    checkIp().then(allowed => {
      if (this.readyState !== XMLHttpRequest.OPENED) return; // запрос отменили во время проверки
      if (allowed) {
        originalSend.call(this, body);
        return;
      }
      console.warn(BLOCKED_TEXT);
      this.dispatchEvent(new ProgressEvent('error'));
      this.dispatchEvent(new ProgressEvent('loadend'));
    });
  };

  // Загрузку страницы через Service Worker правила блокировки не видят, и она обходит проверку
  async function removeServiceWorkers() {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map(registration => registration.unregister()));
  }

  if (window.ServiceWorkerContainer) {
    ServiceWorkerContainer.prototype.register = async function register() {
      throw new DOMException('[claude-no-block] Service Worker отключён', 'SecurityError');
    };
    removeServiceWorkers().catch(error => {
      console.error('[claude-no-block] не удалось отключить Service Worker:', error);
    });
  }
})();
