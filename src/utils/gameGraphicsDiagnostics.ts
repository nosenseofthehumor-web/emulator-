import { withDeadline } from './asyncDeadline';

const GAME_PACKAGE = 'jp.konami.pesam';
const GRAPHICS_LOG = /EGL_BAD|eglCreate|eglChoose|OpenGL|\bGLES\b|GL_VERSION|GL_RENDERER|Vulkan|LogRHI|LogAndroid|LogVulkan|LogOpenGL|DeviceProfile|texture.*(format|support)|ASTC|ETC2|UnsatisfiedLinkError|dlopen failed|libhoudini|libndk_translation|Fatal signal|FATAL EXCEPTION/i;

export function redactDiagnostic(text: string): string {
  return text
    .replace(/https?:\/\/[^\s"<>]+/gi, '[URL omitted]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email omitted]')
    .replace(/\b(token|password|authorization|cookie)\s*[:=]\s*[^\s,;]+/gi, '$1=[redacted]');
}

export function filterGameGraphicsLogs(text: string): string {
  return redactDiagnostic(text.split(/\r?\n/).filter((line) => GRAPHICS_LOG.test(line))
    .slice(-60).map((line) => line.slice(0, 1000)).join('\n')).slice(-12000);
}

/** Read-only, user-triggered diagnostics. Never clears logs or restarts an app. */
export async function collectGameGraphicsDiagnostics(
  shell: (command: string) => Promise<string>,
): Promise<string> {
  const lines = [
    'eFootball graphics diagnostics (read-only)',
    'Keep the game error dialog open while collecting. No swipe test or app restart is performed.',
    'Logs stay in this page unless you copy/share them. Review before sharing; redaction is best-effort.',
    '',
  ];
  const read = async (command: string) => {
    try {
      return await withDeadline(shell(command), 8000, 'Command timed out');
    } catch (error) {
      return `<${error instanceof Error ? error.message : String(error)}>`;
    }
  };
  const add = (label: string, text: string) => {
    lines.push(`${label}: ${redactDiagnostic(text.trim()).slice(0, 12000) || '(empty)'}`);
  };
  add('gles-advertised', await read('getprop ro.opengles.version'));
  add('compositor-context (not a test of the game context)',
    await read('dumpsys SurfaceFlinger | sed -n "/GLES: /p"'));
  add('native-bridge', await read('getprop ro.dalvik.vm.native.bridge'));
  add('device-abis', await read('getprop ro.product.cpu.abilist'));
  add('graphics-features', (await read('pm list features')).split(/\r?\n/)
    .filter((line) => /gles|vulkan|opengl|^</i.test(line)).join('\n'));
  add('game-package', GAME_PACKAGE);
  add('installed-apks', await read(`pm path ${GAME_PACKAGE}`));
  add('game-build-and-abi', await read(`dumpsys package ${GAME_PACKAGE} | sed -n "/versionName=/p; /versionCode=/p; /primaryCpuAbi=/p; /secondaryCpuAbi=/p; /minSdk=/p; /targetSdk=/p"`));
  const rawPids = (await read(`pidof ${GAME_PACKAGE}`)).trim();
  // Only validated numeric PIDs may be interpolated into a command. Do not
  // fall back to unscoped logcat if the game has exited or pidof failed.
  if (!/^\d+(?:\s+\d+)*$/.test(rawPids)) {
    add('game-process', rawPids || 'not running');
    lines.push('No live game PID: reopen the game, leave its error dialog visible, then collect again. No unscoped logs were read.');
  } else {
    for (const pid of [...new Set(rawPids.split(/\s+/))].slice(0, 4)) {
      add('game-pid', pid);
      const logs = await read(`logcat -d -t 500 --pid=${pid} -v brief`);
      add('game-graphics-log', logs.startsWith('<') ? logs
        : filterGameGraphicsLogs(logs) || 'No matching graphics errors in recent logs. This does not prove compatibility.');
    }
  }
  lines.push('', 'ES 3.1 in the compositor does not prove the translated game can create its required context or use every required extension.');
  return lines.join('\n');
}
