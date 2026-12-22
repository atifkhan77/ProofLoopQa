import dns from 'node:dns/promises';
import net from 'node:net';

/** Special-purpose ranges, the same policy as apps/api/src/utils/ssrf-guard.ts. */
const blocked = new net.BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(network, prefix, 'ipv4');
}
for (const [network, prefix] of [
  ['::', 128], ['::1', 128], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64],
  ['2001:db8::', 32], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
] as const) {
  blocked.addSubnet(network, prefix, 'ipv6');
}

/** BlockList matches IPv4-mapped IPv6 addresses (::ffff:a.b.c.d) against the IPv4 rules itself. */
export function isPublicAddress(address: string): boolean {
  const family = net.isIP(address);
  return family !== 0 && !blocked.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

export type Resolver = (hostname: string) => Promise<string[]>;

const resolveAll: Resolver = async (hostname) => (await dns.lookup(hostname, { all: true })).map((entry) => entry.address);

export interface RepositoryTarget {
  url: string;
  /** `host:port:address` for git's http.curloptResolve: the address that was checked is the one used. */
  pin: string | null;
}

/** REPOSITORY_ALLOWED_HOSTS: comma-separated names of internal Git servers that may be private. */
const allowedHosts = () => new Set((process.env.REPOSITORY_ALLOWED_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean));

/** Validates a user-supplied clone URL. Throws an Error whose message is safe to show in the run log. */
export async function checkRepositoryUrl(repository: string, resolve: Resolver = resolveAll): Promise<RepositoryTarget> {
  let url: URL;
  try {
    url = new URL(repository);
  } catch {
    throw new Error('Repository URL is not valid');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Repository URL must use http or https');
  if (url.username || url.password) throw new Error('Repository URL must not contain credentials');

  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (allowedHosts().has(hostname)) return { url: url.toString(), pin: null };

  const addresses = net.isIP(hostname)
    ? [hostname]
    : await resolve(hostname).catch(() => {
        throw new Error(`Repository host ${hostname} could not be resolved`);
      });
  if (addresses.length === 0 || !addresses.every(isPublicAddress)) {
    throw new Error(`Repository host ${hostname} is not a public address`);
  }
  const port = url.port || (url.protocol === 'https:' ? '443' : '80');
  const pinned = addresses.map((address) => (net.isIPv6(address) ? `[${address}]` : address)).join(',');
  return { url: url.toString(), pin: net.isIP(hostname) ? null : `${hostname}:${port}:${pinned}` };
}
