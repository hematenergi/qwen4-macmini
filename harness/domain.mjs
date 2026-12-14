import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { settings } from './settings.mjs';

function name(host) {
  return host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
}

function matches(host, pattern) {
  const domain = name(pattern);
  return domain.startsWith('*.')
    ? host.endsWith(domain.slice(1)) && host !== domain.slice(2)
    : host === domain;
}

function isProhibited(host) {
  if (host === 'metadata' || matches(host, 'metadata.google.internal') || matches(host, '*.metadata.google.internal')) return true;
  if (isIP(host) === 4) return /^(?:169\.254\.|100\.100\.100\.200$|0\.)/.test(host);
  if (isIP(host) !== 6) return false;

  // URL normalizes IPv6, including IPv4-mapped addresses.
  const ip = new URL('http://[' + host + ']').hostname.slice(1, -1);
  if (/^(?:fe[89ab][0-9a-f]:|fd00:ec2:|fd20:ce:|::$)/.test(ip)) return true;
  const mapped = ip.match(/^::ffff:([\da-f]{1,4}):([\da-f]{1,4})$/);
  if (!mapped) return false;
  const [, hi, lo] = mapped.map((part) => parseInt(part, 16));
  return isProhibited([hi >> 8, hi & 255, lo >> 8, lo & 255].join('.'));
}

export function validateUrl(address, { block = [], allow = [] } = settings.domain) {
  if (typeof address !== 'string') throw new Error('The address must be a string.');
  const url = new URL(address);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Use an HTTP or HTTPS URL without credentials.');
  }
  const host = name(url.hostname);
  const local = host === 'localhost' || host === '::1' || (isIP(host) === 4 && host.startsWith('127.'));
  if (isProhibited(host) || block.some((pattern) => matches(host, pattern)) ||
      (allow.length && !local && !allow.some((pattern) => matches(host, pattern)))) {
    throw new Error('Blocked domain: ' + host);
  }
  url.hash = '';
  return url;
}

export async function resolveDestination(url, resolver = lookup) {
  const host = name(url.hostname);
  const literal = isIP(host);
  const address = literal ? [{ address: host, family: literal }] : await resolver(host, { all: true });
  if (!address.length || address.some(({ address }) => isProhibited(address))) {
    throw new Error('Blocked destination address: ' + host);
  }
  return address;
}

// Use only the validated DNS results. Node can try both IPv4 and IPv6.
export function pinnedLookup(address) {
  return (_host, options, cb) => options.all
    ? cb(null, address) : cb(null, address[0].address, address[0].family);
}
