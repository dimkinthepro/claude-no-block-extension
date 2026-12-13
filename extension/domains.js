// Частые составные суффиксы, где основной домен состоит из трёх частей (example.co.uk).
// Упрощение вместо полного Public Suffix List
const MULTI_PART_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'me.uk', 'ltd.uk', 'plc.uk',
  'com.au', 'net.au', 'org.au', 'edu.au', 'gov.au',
  'co.nz', 'org.nz', 'net.nz', 'co.za', 'org.za',
  'co.jp', 'ne.jp', 'or.jp', 'ac.jp', 'go.jp',
  'co.kr', 'or.kr', 'com.cn', 'net.cn', 'org.cn', 'gov.cn',
  'com.hk', 'com.tw', 'com.sg', 'com.my', 'com.ph', 'com.vn',
  'co.in', 'net.in', 'org.in', 'co.id', 'co.th', 'co.il',
  'com.br', 'net.br', 'org.br', 'com.ar', 'com.mx', 'com.co', 'com.pe', 'com.ve', 'com.uy',
  'com.tr', 'net.tr', 'org.tr', 'com.ua', 'com.pl', 'com.es', 'com.pt', 'com.gr', 'com.ro',
  'com.eg', 'com.sa', 'com.ng', 'com.pk', 'com.bd', 'co.ke',
]);

const IPV4_RE = /^\d+\.\d+\.\d+\.\d+$/;

export function rootDomain(host) {
  if (host.includes(':') || IPV4_RE.test(host)) return host;
  const parts = host.split('.');
  const suffixLength = MULTI_PART_SUFFIXES.has(parts.slice(-2).join('.')) ? 2 : 1;
  return parts.slice(-(suffixLength + 1)).join('.');
}

function sumTypes(typesList) {
  const sum = {};
  typesList.flatMap(Object.entries).forEach(([type, count]) => {
    sum[type] = (sum[type] ?? 0) + count;
  });
  return sum;
}

function toRow(host, types, hosts = []) {
  const total = Object.values(types).reduce((sum, count) => sum + count, 0);
  return { host, types, total, hosts };
}

const byTotal = (a, b) => b.total - a.total || a.host.localeCompare(b.host);

/**
 * Превращает статистику «хост → тип → число запросов» в отсортированные строки.
 * Группа из одного хоста показывается под его полным именем.
 */
export function buildRows(stats, { grouped, thirdPartyOnly, pageHost }) {
  const pageRoot = rootDomain(pageHost);
  const rows = Object.entries(stats)
    .map(([host, types]) => toRow(host, types))
    .filter(({ host }) => !thirdPartyOnly || rootDomain(host) !== pageRoot)
    .sort(byTotal);
  if (!grouped) return rows;

  return Object.entries(Object.groupBy(rows, ({ host }) => rootDomain(host)))
    .map(([root, hosts]) =>
      hosts.length === 1 ? hosts[0] : toRow(root, sumTypes(hosts.map(({ types }) => types)), hosts),
    )
    .sort(byTotal);
}

export function formatTypes(types) {
  return Object.entries(types).map(([type, count]) => `${type}:${count}`).join(' ');
}

export function toCsv(stats) {
  const rows = buildRows(stats, { grouped: false, thirdPartyOnly: false, pageHost: '' });
  const lines = rows.map(({ host, types, total }) =>
    [rootDomain(host), host, total, formatTypes(types)].join(','),
  );
  return ['domain,host,count,types', ...lines].join('\n');
}
