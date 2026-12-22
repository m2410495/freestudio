import { isIP } from 'node:net';

export const port = Number(process.env.FREESTUDIO_PORT ?? 4173);
export const host = (process.env.FREESTUDIO_HOST ?? '127.0.0.1').trim().toLowerCase();
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid FREESTUDIO_PORT');
if (!isIP(host) && !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(host)) throw new Error('Invalid FREESTUDIO_HOST');

export const wildcard = host === '0.0.0.0' || host === '::';
const clientHost = host === '0.0.0.0' ? '127.0.0.1' : host === '::' ? '::1' : host;
const authority = name => (isIP(name) === 6 ? `[${name}]` : name) + (port === 80 ? '' : ':' + port);
export const address = 'http://' + authority(clientHost);

export function permitsRequest(request) {
  const actual = request.socket.localAddress?.replace(/^::ffff:/,'');
  const loopback = actual === '127.0.0.1' || actual === '::1';
  const trusted = new Set(wildcard && actual ? [authority(actual)] : [authority(host)]);
  if (loopback) trusted.add(authority('localhost'));
  const requested = request.headers.host?.toLowerCase();
  const canonical = port === 80 && requested?.endsWith(':80') ? requested.slice(0,-3) : requested;
  return trusted.has(canonical) && (!request.headers.origin || request.headers.origin === 'http://' + canonical);
}
