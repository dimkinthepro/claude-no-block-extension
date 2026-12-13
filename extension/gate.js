import { OPEN_PAGE_MESSAGE, RETRY_INTERVAL_MS } from './config.js';
import { isGuardedUrl, loadGuardedDomains } from './guarded-domains.js';

const statusElement = document.getElementById('status');
const retryButton = document.getElementById('retry');
const targetUrl = location.hash.slice(1);
let retryTimer = null;

function describeAddresses(addresses) {
  if (addresses.length === 0) return 'IP не определён';
  return addresses.map(({ ip, country }) => `${ip} — ${country ?? 'страна не определена'}`).join(', ');
}

async function openWhenAllowed() {
  clearTimeout(retryTimer);
  retryButton.disabled = true;
  try {
    const { allowed, addresses } = await chrome.runtime.sendMessage(OPEN_PAGE_MESSAGE);
    if (allowed) {
      history.back(); // предыдущая запись истории — заблокированный адрес, он загрузится заново
      return;
    }
    statusElement.textContent = `Доступ к ${new URL(targetUrl).hostname} закрыт: ${describeAddresses(addresses)}`;
  } catch (error) {
    console.error('Не удалось выполнить проверку:', error);
    statusElement.textContent = 'Не удалось выполнить проверку IP';
  }
  retryButton.hidden = false;
  retryButton.disabled = false;
  retryTimer = setTimeout(openWhenAllowed, RETRY_INTERVAL_MS);
}

if (isGuardedUrl(targetUrl, await loadGuardedDomains())) {
  retryButton.addEventListener('click', openWhenAllowed);
  openWhenAllowed();
} else {
  statusElement.textContent = 'Некорректный адрес для перехода';
}
