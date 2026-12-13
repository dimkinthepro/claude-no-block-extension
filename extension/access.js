import { BLOCKED_COUNTRIES, REQUEST_TIMEOUT_MS } from './config.js';

// Хосты доступны только по своей версии протокола, поэтому IPv4 и IPv6 проверяются отдельно.
// Сервисы намеренно без HTTP/2: правило в rules.json закрывает соединение после каждого ответа.
// Иначе Chrome переиспользует старое соединение и после переключения VPN видит прежний IP
const IPV4_URLS = ['https://ipv4.whatismyip.akamai.com/', 'https://ipv4.nsupdate.info/myip'];
const IPV6_URLS = ['https://ipv6.whatismyip.akamai.com/', 'https://ipv6.nsupdate.info/myip'];

const GEO_PROVIDERS = [
  { url: ip => `https://api.country.is/${ip}`, pick: json => json.country },
  { url: ip => `https://ipwho.is/${ip}`, pick: json => json.country_code },
  { url: ip => `https://ipinfo.io/${ip}/json`, pick: json => json.country },
];

// Блокировка этих хостов сделала бы проверку IP невозможной
export const CHECK_SERVICE_HOSTS = [...IPV4_URLS, ...IPV6_URLS, ...GEO_PROVIDERS.map(({ url }) => url(''))]
  .map(url => new URL(url).hostname);

const IPV4_RE = /^(\d{1,3}\.){3}\d{1,3}$/;
const IPV6_RE = /^(?=.*:)[0-9A-Fa-f:.]{2,45}$/;
const COUNTRY_RE = /^[A-Za-z]{2}$/;

export async function fetchText(url) {
  const response = await fetch(url, {
    cache: 'no-store',
    credentials: 'omit',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

async function detectIp(urls, pattern, request) {
  const attempts = urls.map(async url => {
    const ip = (await request(url)).trim();
    if (!pattern.test(ip)) throw new Error(`Некорректный IP от ${url}`);
    return ip;
  });
  // Отказ всех сервисов — штатный случай: например, в сети нет IPv6
  return Promise.any(attempts).catch(() => null);
}

async function detectCountry(ip, request) {
  geo_providers: for (const { url, pick } of GEO_PROVIDERS) {
    const geoUrl = url(encodeURIComponent(ip));
    try {
      const country = pick(JSON.parse(await request(geoUrl)));
      if (COUNTRY_RE.test(country ?? '')) return country.toUpperCase();
      console.warn('Геосервис не вернул страну:', geoUrl);
    } catch (error) {
      console.warn('Геосервис не ответил:', geoUrl, error);
    }
  }
  return null;
}

/**
 * Доступ разрешён, только если IPv4 определён и страны всех найденных адресов известны и не запрещены.
 * knownCountries — результаты прошлых проверок в виде «IP → страна».
 */
export async function evaluateAccess(knownCountries = {}, request = fetchText) {
  const [ipv4, ipv6] = await Promise.all([
    detectIp(IPV4_URLS, IPV4_RE, request),
    detectIp(IPV6_URLS, IPV6_RE, request),
  ]);
  const ips = [ipv4, ipv6].filter(Boolean);
  const addresses = await Promise.all(
    ips.map(async ip => ({ ip, country: knownCountries[ip] ?? (await detectCountry(ip, request)) })),
  );
  const allowed =
    ipv4 !== null &&
    addresses.every(({ country }) => country !== null && !BLOCKED_COUNTRIES.includes(country));
  return { allowed, addresses };
}
