import { CHECK_SERVICE_HOSTS } from './access.js';
import {
  GUARDED_DOMAINS_KEY, isGuardedHost, loadGuardedDomains, parseDomain, saveGuardedDomains, toPattern,
} from './guarded-domains.js';

const element = id => document.getElementById(id);
const domainInput = element('domain');

let domains = await loadGuardedDomains();

function showMessage(text) {
  element('message').textContent = text;
}

function findProblem(domain) {
  if (!domain) return 'Некорректный домен. Пример: example.com';
  if (isGuardedHost(domain, domains)) return `${domain} уже блокируется`;
  if (CHECK_SERVICE_HOSTS.some(host => isGuardedHost(host, [domain]))) {
    return `${domain} нужен для проверки IP, его нельзя заблокировать`;
  }
  return null;
}

async function addDomain(event) {
  event.preventDefault();
  const domain = parseDomain(domainInput.value);
  const problem = findProblem(domain);
  if (problem) {
    showMessage(problem);
    return;
  }
  try {
    // Без доступа к сайту нельзя проверять IP перед его запросами
    if (!(await chrome.permissions.request({ origins: [toPattern(domain)] }))) {
      showMessage(`${domain} не добавлен: нет разрешения на доступ к сайту`);
      return;
    }
    await saveGuardedDomains([...new Set([...(await loadGuardedDomains()), domain])]);
    domainInput.value = '';
    showMessage(`${domain} добавлен. Обновите его открытые вкладки`);
  } catch (error) {
    console.error('Не удалось добавить домен:', domain, error);
    showMessage(`Не удалось добавить ${domain}`);
  }
}

async function removeDomain(domain) {
  try {
    await saveGuardedDomains((await loadGuardedDomains()).filter(item => item !== domain));
    showMessage(`${domain} удалён. Обновите его открытые вкладки`);
  } catch (error) {
    console.error('Не удалось удалить домен:', domain, error);
    showMessage(`Не удалось удалить ${domain}`);
  }
}

function createRow(domain) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Удалить';
  button.ariaLabel = `Удалить ${domain}`;
  button.addEventListener('click', () => removeDomain(domain));

  const line = document.createElement('tr');
  const hostCell = line.insertCell();
  hostCell.className = 'host';
  hostCell.textContent = domain;
  const actionCell = line.insertCell();
  actionCell.className = 'total';
  actionCell.append(button);
  return line;
}

function renderDomains() {
  element('domains').replaceChildren(...domains.map(createRow));
  element('empty').hidden = domains.length > 0;
}

element('add').addEventListener('submit', addDomain);
chrome.storage.local.onChanged.addListener(async changes => {
  if (!(GUARDED_DOMAINS_KEY in changes)) return;
  domains = await loadGuardedDomains();
  renderDomains();
});

renderDomains();
