import { DeviceKind, Service, ServiceKind } from '../../shared/network';

/** Text from a device: one line, no hidden characters, not long. */
export const tidy = (text: unknown, most = 60): string =>
  String(text ?? '').replace(/\\(.)/g, '$1').replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, most).trim();

type Known = [kind: ServiceKind, name: string, web?: 'http' | 'https'];
/** Announced over Bonjour. */
export const ANNOUNCED: Record<string, Known> = {
  _http: ['web', 'Web page', 'http'], _https: ['web', 'Web page', 'https'], _ipp: ['printer', 'Printing'], _ipps: ['printer', 'Printing'], _printer: ['printer', 'Printing'], '_pdl-datastream': ['printer', 'Printing'],
  _scanner: ['printer', 'Scanning'], _uscan: ['printer', 'Scanning'], _smb: ['files', 'Shared folders'], _afpovertcp: ['files', 'Shared folders (Mac)'], _nfs: ['files', 'Shared folders (NFS)'], _ftp: ['files', 'File transfer (FTP)'],
  _webdav: ['files', 'Shared folders (WebDAV)'], _adisk: ['files', 'Time Machine backups'], _ssh: ['remote', 'Remote login (SSH)'], '_sftp-ssh': ['remote', 'File transfer (SFTP)'], _rfb: ['remote', 'Screen sharing'], _rdp: ['remote', 'Remote desktop'],
  _googlecast: ['media', 'Google Cast'], _airplay: ['media', 'AirPlay'], _raop: ['media', 'AirPlay sound'], '_spotify-connect': ['media', 'Spotify'], _sonos: ['media', 'Sonos'], '_androidtvremote2': ['media', 'Android TV'], _daap: ['media', 'Music library'],
  _hap: ['home', 'HomeKit'], _hue: ['home', 'Philips Hue'], '_home-assistant': ['home', 'Home Assistant', 'http'], _mqtt: ['home', 'MQTT messages'], _matter: ['home', 'Matter'], _matterc: ['home', 'Matter'], _esphomelib: ['home', 'ESPHome'], _shelly: ['home', 'Shelly', 'http'],
  _rtsp: ['camera', 'Camera'], '_axis-video': ['camera', 'Camera', 'http'], _postgresql: ['database', 'PostgreSQL'], _mysql: ['database', 'MySQL'], _mongodb: ['database', 'MongoDB'], _redis: ['database', 'Redis'], _ollama: ['model', 'Ollama', 'http'],
  _workstation: ['other', 'Computer'], '_device-info': ['other', 'Device'],
};

/** About forty doors that say what is behind them. */
export const PORTS: Record<number, Known> = {
  21: ['files', 'File transfer (FTP)'], 22: ['remote', 'Remote login (SSH)'], 23: ['remote', 'Remote login (Telnet)'], 80: ['web', 'Web page', 'http'], 443: ['web', 'Web page', 'https'], 445: ['files', 'Shared folders'],
  515: ['printer', 'Printing'], 548: ['files', 'Shared folders (Mac)'], 554: ['camera', 'Camera'], 631: ['printer', 'Printing'], 1234: ['model', 'LM Studio', 'http'], 1400: ['media', 'Sonos', 'http'], 1433: ['database', 'SQL Server'],
  1521: ['database', 'Oracle'], 1883: ['home', 'MQTT messages'], 2049: ['files', 'Shared folders (NFS)'], 3000: ['web', 'Web page', 'http'], 3306: ['database', 'MySQL'], 3389: ['remote', 'Remote desktop'], 3847: ['other', 'Chute'],
  5000: ['web', 'Web page', 'http'], 5001: ['web', 'Web page', 'https'], 5432: ['database', 'PostgreSQL'], 5900: ['remote', 'Screen sharing'], 5984: ['database', 'CouchDB', 'http'], 6379: ['database', 'Redis'], 7000: ['media', 'AirPlay'],
  8000: ['web', 'Web page', 'http'], 8006: ['web', 'Proxmox', 'https'], 8009: ['media', 'Google Cast'], 8080: ['web', 'Web page', 'http'], 8081: ['web', 'Web page', 'http'], 8086: ['database', 'InfluxDB', 'http'], 8096: ['media', 'Jellyfin', 'http'],
  8123: ['home', 'Home Assistant', 'http'], 8443: ['web', 'Web page', 'https'], 8888: ['web', 'Web page', 'http'], 9000: ['web', 'Web page', 'http'], 9100: ['printer', 'Printing'], 9200: ['database', 'Elasticsearch', 'http'], 11434: ['model', 'Ollama', 'http'],
  27017: ['database', 'MongoDB'], 32400: ['media', 'Plex', 'http'],
};

export function service(known: Known, address: string, port?: number, name?: string): Service {
  const [kind, usual, web] = known;
  const plain = (web === 'http' && port === 80) || (web === 'https' && port === 443);
  return { kind, name: tidy(name) || usual, ...(port && { port }), ...(web && port && { url: `${web}://${address}${plain ? '' : `:${port}`}/` }), ...(usual === 'Shared folders' && { path: `\\\\${address}` }) };
}

const ORDER: ServiceKind[] = ['printer', 'camera', 'files', 'media', 'home', 'model', 'database', 'remote', 'web', 'other'];
export const kindOf = (services: Service[]): DeviceKind => {
  const kind = ORDER.find((k) => services.some((s) => s.kind === k)) ?? 'other';
  return kind === 'remote' ? 'computer' : kind;
};
