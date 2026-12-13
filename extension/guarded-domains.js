import { DEFAULT_GUARDED_DOMAINS } from './config.js';

export const GUARDED_DOMAINS_KEY = 'guardedDomains';

// Последняя часть начинается с буквы, поэтому IP-адреса не подходят
const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const MAX_DOMAIN_LENGTH = 253;

export async function loadGuardedDomains() {
  const stored = await chrome.storage.local.get(GUARDED_DOMAINS_KEY);
  return stored[GUARDED_DOMAINS_KEY] ?? DEFAULT_GUARDED_DOMAINS;
}

export function saveGuardedDomains(domains) {
  return chrome.storage.local.set({ [GUARDED_DOMAINS_KEY]: domains });
}

export const toPattern = domain => `*://*.${domain}/*`;

// Принимает домен или адрес страницы, возвращает null, если домен некорректный
export function parseDomain(input) {
  const value = input.trim().replace(/^\*\./, '');
  const url = value.includes('://') ? value : `https://${value}`;
  if (!URL.canParse(url)) return null;
  const domain = new URL(url).hostname.replace(/\.$/, '');
  return domain.length <= MAX_DOMAIN_LENGTH && DOMAIN_RE.test(domain) ? domain : null;
}

export function isGuardedHost(host, domains) {
  return domains.some(domain => host === domain || host.endsWith(`.${domain}`));
}

export function isGuardedUrl(value, domains) {
  if (!URL.canParse(value)) return false;
  const { protocol, hostname } = new URL(value);
  if (protocol !== 'https:' && protocol !== 'http:') return false;
  return isGuardedHost(hostname, domains);
}
