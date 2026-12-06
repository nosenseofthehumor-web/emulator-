import { withDeadline } from './asyncDeadline';
import { redactDiagnostic } from './gameGraphicsDiagnostics';

const PACKAGES = ['com.google.android.youtube', 'com.android.chrome'] as const;
const ERROR_LINE = /SSLHandshake|CertPathValidator|ERR_CERT_|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_NETWORK_|ERR_CONNECTION_|ERR_TUNNEL_|UnknownHostException|HttpDataSource|InvalidResponseCode|ERROR_CODE_IO|playabilityStatus|UNPLAYABLE|LOGIN_REQUIRED|BOT_CHECK|(?:response|status|http)[^\n]{0,35}\b(?:403|429|451)\b|(?:ExoPlayer|MediaCodec|CodecException|c2\.android|Cronet)[^\n]*(?:error|fail|exception)/i;
// Drop entire sensitive lines: replacing only the first word of a Bearer
// header, for example, would leave the credential behind.
const SENSITIVE_LINE = /\btoken\b|\bsignature\b|authorization|\bcookie\b|set-cookie|access[_-]?token|refresh[_-]?token|id[_-]?token|\bBearer\s|visitor[_-]?data|poToken|SAPISID|LOGIN_INFO|\bpassword\b/i;

export function playbackErrorLines(text: string): string {
  return text.split(/\r?\n/).filter((line) => ERROR_LINE.test(line) && !SENSITIVE_LINE.test(line))
    .slice(-40).map((line) => redactDiagnostic(line)
      .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[IP omitted]').slice(0, 700)).join('\n');
}

/** No probes to external sites, settings changes, log clears or app restarts. */
export async function collectPlaybackDiagnostics(
  shell: (command: string) => Promise<string>,
  now: () => number = Date.now,
): Promise<string> {
  const lines = [
    'Playback / network diagnostics (read-only)',
    'Collect while YouTube is showing the error. No app data, accounts or settings are changed.',
    'No external requests are made. Scoped error logs are filtered/redacted; review before sharing.',
    '',
  ];
  const read = async (command: string) => {
    try { return await withDeadline(shell(command), 4000, 'Command timed out'); }
    catch { return '<unavailable>'; }
  };
  const add = (label: string, value: string) => lines.push(`${label}: ${value || '(empty)'}`);
  const deviceUtc = (await read('date -u +%Y-%m-%dT%H:%M:%SZ')).trim();
  const browserTime = now();
  add('browser-utc', new Date(browserTime).toISOString());
  add('android-utc', /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(deviceUtc) ? deviceUtc : '<unavailable>');
  const difference = Math.round((Date.parse(deviceUtc) - browserTime) / 1000);
  if (Number.isFinite(difference)) add('android-minus-browser-seconds', String(difference));
  const autoTime = (await read('settings get global auto_time')).trim();
  add('automatic-time', autoTime === '1' ? 'enabled' : autoTime === '0' ? 'disabled' : '<unavailable>');
  const dns = (await read('settings get global private_dns_mode')).trim();
  add('private-dns-mode', ['off', 'opportunistic', 'hostname'].includes(dns) ? dns : '<not specified/unavailable>');
  const proxy = (await read('settings get global http_proxy')).trim();
  const proxyHost = (await read('settings get global global_http_proxy_host')).trim();
  const configured = (v: string) => !['', 'null', ':0', '<unavailable>'].includes(v);
  add('android-http-proxy', configured(proxy) || configured(proxyHost) ? 'configured (address omitted)' :
    proxy === '<unavailable>' || proxyHost === '<unavailable>' ? '<partly unavailable>' : 'not configured');
  const connectivity = await read('dumpsys connectivity');
  add('network-validation', connectivity === '<unavailable>' ? connectivity :
    /\bVALIDATED\b/.test(connectivity) ? 'VALIDATED marker present' : 'no VALIDATED marker found');
  lines.push('Validation markers can include other/historical networks; they do not prove YouTube endpoints are reachable.');

  let errors = '';
  for (const pkg of PACKAGES) {
    const details = await read(`dumpsys package ${pkg}`);
    const build = details.split(/\r?\n/).filter((line) => /versionName=|versionCode=|primaryCpuAbi=/.test(line))
      .slice(0, 5).map((line) => redactDiagnostic(line.trim()).slice(0, 300)).join(' | ');
    add(`${pkg}-build`, build || '<not installed/unavailable>');
    const pids = (await read(`pidof ${pkg}`)).trim();
    if (!/^[1-9]\d{0,8}(?:\s+[1-9]\d{0,8})*$/.test(pids)) {
      add(`${pkg}-logs`, 'no validated live PID; no unscoped logs read');
      continue;
    }
    // One main-process log per app; never read global account/browser logs.
    const pid = pids.split(/\s+/)[0];
    const logs = await read(`logcat -d -t 350 --pid=${pid} -v brief`);
    const filtered = playbackErrorLines(logs);
    errors += filtered + '\n';
    add(`${pkg}-recent-errors`, logs === '<unavailable>' ? logs : filtered || 'no matching recent main-process errors');
  }
  lines.push('', 'Interpretation (evidence, not a definitive diagnosis):');
  if (Number.isFinite(difference) && Math.abs(difference) > 300) lines.push('- Android differs from the browser by over five minutes. Check automatic date/time; either clock could be wrong.');
  if (/ERR_CERT_|SSLHandshake|CertPathValidator/i.test(errors)) lines.push('- TLS/certificate errors are present. Check clock and network trust before assuming an IP restriction.');
  if (/ERR_NAME_NOT_RESOLVED|UnknownHostException/i.test(errors)) lines.push('- DNS resolution errors are present. Investigate Android/network DNS.');
  if (/\b403\b|\b429\b|\b451\b|UNPLAYABLE|LOGIN_REQUIRED|BOT_CHECK/i.test(errors)) lines.push('- Server refusal/rate-limit/player-status evidence is present. This alone does not distinguish IP, account, region or client policy.');
  if (/MediaCodec|CodecException|c2\.android/i.test(errors)) lines.push('- Codec errors are present; Android playback compatibility needs investigation.');
  lines.push('- Failure in both app and browser suggests a shared dependency, but does not by itself prove a cloud-IP block.',
    '- Absence of matching logs does not establish health: browser renderer/network subprocesses and server response bodies are not captured.',
    '- Do not clear app storage, remove Google accounts or restart an unbacked-up device to run this report.');
  return lines.join('\n').slice(0, 24000);
}
