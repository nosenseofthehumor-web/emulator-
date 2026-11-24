import JSZip from 'jszip';
import type { ApkMetadata, InstalledApp } from '../types/emulator';

/**
 * Extracts readable strings from Android Binary XML (AXML) AndroidManifest.xml.
 * Handles both UTF-8 and UTF-16LE string pool chunks safely with strict bounds checks.
 */
function extractStringsFromBinaryXml(buffer: ArrayBuffer): string[] {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 32) return [];

  const view = new DataView(buffer);
  const strings: string[] = [];

  // Check if plain UTF-8 XML text (e.g. demo APKs or uncompressed XML)
  if (bytes[0] === 0x3c) {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    const attrMatches = text.matchAll(/(?:package|android:name|android:versionName|android:label)="([^"]+)"/g);
    for (const m of attrMatches) {
      if (m[1]) strings.push(m[1]);
    }
    return Array.from(new Set(strings));
  }

  // Binary AXML header: magic 0x00080003 (little-endian: 03 00 08 00)
  const magic = view.getUint32(0, true);
  if (magic !== 0x00080003 && (magic & 0xffff) !== 0x0003) {
    return fallbackAsciiScan(bytes);
  }

  // StringPool chunk typically starts at byte offset 8
  let offset = 8;
  while (offset + 8 < bytes.length) {
    const chunkType = view.getUint16(offset, true);
    const chunkSize = view.getUint32(offset + 4, true);
    if (chunkSize < 8 || offset + chunkSize > bytes.length) break;

    // RES_STRING_POOL_TYPE = 0x0001
    if (chunkType === 0x0001 && offset + 28 <= bytes.length) {
      const stringCount = view.getUint32(offset + 8, true);
      const flags = view.getUint32(offset + 16, true);
      const stringsStart = view.getUint32(offset + 20, true);
      const isUtf8 = (flags & (1 << 8)) !== 0;

      const offsetsBase = offset + 28;
      const dataBase = offset + stringsStart;

      const safeCount = Math.min(stringCount, 2000);
      for (let i = 0; i < safeCount; i++) {
        const ptrPos = offsetsBase + i * 4;
        if (ptrPos + 4 > offset + chunkSize) break;
        const strOffset = view.getUint32(ptrPos, true);
        let pos = dataBase + strOffset;
        if (pos >= offset + chunkSize) continue;

        if (isUtf8) {
          // UTF-8 length encoded as 1 or 2 bytes (char len, then byte len)
          let charLen = bytes[pos++];
          if (charLen & 0x80 && pos < bytes.length) {
            charLen = ((charLen & 0x7f) << 8) | bytes[pos++];
          }
          if (pos >= bytes.length) continue;
          let byteLen = bytes[pos++];
          if (byteLen & 0x80 && pos < bytes.length) {
            byteLen = ((byteLen & 0x7f) << 8) | bytes[pos++];
          }
          if (byteLen > 0 && byteLen < 512 && pos + byteLen <= bytes.length) {
            const decoded = new TextDecoder('utf-8', { fatal: false }).decode(
              bytes.subarray(pos, pos + byteLen)
            );
            if (decoded.trim()) strings.push(decoded.trim());
          }
        } else {
          // UTF-16LE length (2 or 4 bytes)
          if (pos + 2 > bytes.length) continue;
          let charLen = view.getUint16(pos, true);
          pos += 2;
          if (charLen & 0x8000 && pos + 2 <= bytes.length) {
            charLen = ((charLen & 0x7fff) << 16) | view.getUint16(pos, true);
            pos += 2;
          }
          const byteLen = charLen * 2;
          if (byteLen > 0 && byteLen < 1024 && pos + byteLen <= bytes.length) {
            const decoded = new TextDecoder('utf-16le', { fatal: false }).decode(
              bytes.subarray(pos, pos + byteLen)
            );
            if (decoded.trim()) strings.push(decoded.trim());
          }
        }
      }
      break;
    }
    offset += chunkSize;
  }

  return strings.length > 0 ? Array.from(new Set(strings)) : fallbackAsciiScan(bytes);
}

function fallbackAsciiScan(bytes: Uint8Array): string[] {
  const found = new Set<string>();
  let current = '';
  for (let i = 0; i < Math.min(bytes.length, 65536); i++) {
    const b = bytes[i];
    if (b >= 32 && b <= 126) {
      current += String.fromCharCode(b);
    } else {
      if (current.length >= 4 && /[a-zA-Z]/.test(current)) {
        found.add(current);
      }
      current = '';
    }
  }
  return Array.from(found);
}

async function resizeImageBlobToThumbnail(blob: Blob, size = 96): Promise<string | undefined> {
  try {
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return undefined;
      ctx.drawImage(img, 0, 0, size, size);
      return canvas.toDataURL('image/png');
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return undefined;
  }
}

function inferAppTitle(fileName: string, packageName: string, manifestStrings: string[]): string {
  // Check if manifest has a clean human-readable label (short, spaces or capitalized, not a path/perm)
  const candidate = manifestStrings.find(
    (s) =>
      s.length >= 2 &&
      s.length <= 28 &&
      !s.includes('/') &&
      !s.includes('.') &&
      !s.startsWith('android') &&
      /^[A-Z]/.test(s)
  );
  if (candidate) return candidate;

  const base = fileName.replace(/\.apk$/i, '').replace(/[_-]+/g, ' ').trim();
  if (base && base.toLowerCase() !== 'app-release' && base.toLowerCase() !== 'base') {
    return base.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 24);
  }
  const pkgTail = packageName.split('.').pop() || 'Android App';
  return pkgTail.replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function parseApkFile(file: File | Blob, fileName: string): Promise<{
  app: InstalledApp;
  metadata: ApkMetadata;
}> {
  const zip = await JSZip.loadAsync(file);
  const allPaths = Object.keys(zip.files);

  let manifestStrings: string[] = [];
  const manifestEntry = zip.file('AndroidManifest.xml');
  if (manifestEntry) {
    const buf = await manifestEntry.async('arraybuffer');
    manifestStrings = extractStringsFromBinaryXml(buf);
  }

  // Extract package name, permissions, activities, version
  const packageCandidate =
    manifestStrings.find((s) => /^[a-z][a-z0-9_]*(\.[a-z0-9_]+){1,5}$/i.test(s) && !s.startsWith('android.') && !s.startsWith('http')) ||
    `com.sideload.${fileName.replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 14) || 'app'}`;

  const permissions = manifestStrings
    .filter((s) => s.startsWith('android.permission.') || s.startsWith('com.google.') && s.includes('permission'))
    .slice(0, 16);

  const activities = manifestStrings
    .filter((s) => s.endsWith('Activity') || s.includes('.MainActivity') || s.includes('Launcher'))
    .slice(0, 10);

  const versionCandidate =
    manifestStrings.find((s) => /^\d+\.\d+(\.\d+)?$/.test(s)) || '1.0.0';

  const dexCount = allPaths.filter((p) => /^classes\d*\.dex$/i.test(p)).length;

  const nativeLibDirs = new Set<string>();
  for (const p of allPaths) {
    const match = p.match(/^lib\/([^/]+)\//);
    if (match?.[1]) nativeLibDirs.add(match[1]);
  }

  // Search for app icon
  const iconPriority = [
    /res\/mipmap-xxxhdpi.*\/ic_launcher.*\.(png|webp)$/i,
    /res\/mipmap-xxhdpi.*\/ic_launcher.*\.(png|webp)$/i,
    /res\/mipmap-xhdpi.*\/ic_launcher.*\.(png|webp)$/i,
    /res\/mipmap-hdpi.*\/ic_launcher.*\.(png|webp)$/i,
    /res\/drawable.*\/(ic_launcher|app_icon|icon).*\.(png|webp)$/i,
    /res\/mipmap.*\/.*\.(png|webp)$/i,
  ];

  let iconDataUrl: string | undefined;
  for (const regex of iconPriority) {
    const matchPath = allPaths.find((p) => regex.test(p) && !p.includes('_round') && !p.includes('foreground'));
    const fallbackPath = allPaths.find((p) => regex.test(p));
    const chosen = matchPath || fallbackPath;
    if (chosen) {
      const iconFile = zip.file(chosen);
      if (iconFile) {
        const blob = await iconFile.async('blob');
        iconDataUrl = await resizeImageBlobToThumbnail(blob, 96);
        if (iconDataUrl) break;
      }
    }
  }

  // Check for HTML5 / WebView bundle inside APK (assets/www/index.html or assets/index.html)
  const webEntryPath = ['assets/www/index.html', 'assets/public/index.html', 'assets/index.html'].find(
    (p) => zip.file(p) !== null
  );
  let webBundleHtml: string | undefined;
  if (webEntryPath) {
    const htmlFile = zip.file(webEntryPath);
    if (htmlFile) {
      webBundleHtml = await htmlFile.async('string');
    }
  }

  const appName = inferAppTitle(fileName, packageCandidate, manifestStrings);
  const totalSize = file.size;

  // Estimate low-memory sandbox footprint based on DEX/web bundle rather than raw ZIP size
  const estimatedRamMb = webEntryPath ? 28 : Math.min(96, Math.max(24, 18 + dexCount * 12));

  const metadata: ApkMetadata = {
    packageName: packageCandidate,
    versionName: versionCandidate,
    minSdk: '24 (Android 7.0)',
    targetSdk: '34 (Android 14)',
    permissions,
    activities: activities.length > 0 ? activities : [`${packageCandidate}.MainActivity`],
    dexCount,
    nativeLibs: Array.from(nativeLibDirs),
    fileCount: allPaths.length,
    totalSize,
    hasWebBundle: Boolean(webEntryPath),
    webBundleEntry: webEntryPath,
    webBundleHtml,
    manifestStrings: manifestStrings.slice(0, 30),
  };

  const palette = ['#0F766E', '#1D4ED8', '#047857', '#4338CA', '#B45309', '#334155'];
  const color = palette[appName.length % palette.length];

  const app: InstalledApp = {
    id: `apk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    packageName: packageCandidate,
    name: appName,
    version: versionCandidate,
    kind: 'apk',
    iconBg: color,
    iconDataUrl,
    estimatedRamMb,
    state: 'stopped',
    lastUsedAt: null,
    installedAt: Date.now(),
    apkMetadata: metadata,
  };

  return { app, metadata };
}

export interface DemoApkTemplate {
  id: string;
  name: string;
  packageName: string;
  version: string;
  description: string;
  iconBg: string;
  estimatedRamMb: number;
  permissions: string[];
  html: string;
}

export const DEMO_APK_TEMPLATES: DemoApkTemplate[] = [
  {
    id: 'demo-2048',
    name: '2048 Pocket',
    packageName: 'org.droidpocket.game2048',
    version: '2.1.4',
    description: 'Classic sliding tile puzzle packaged as a lightweight WebView APK.',
    iconBg: '#B45309',
    estimatedRamMb: 24,
    permissions: ['android.permission.VIBRATE'],
    html: `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
      *{box-sizing:border-box;font-family:system-ui,sans-serif;user-select:none}
      body{margin:0;background:#faf8ef;color:#776e65;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;padding:16px}
      .top{width:100%;max-width:300px;display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}
      .score{background:#bbada0;color:#fff;padding:6px 12px;border-radius:8px;font-weight:700;font-size:14px}
      .grid{width:300px;height:300px;background:#bbada0;border-radius:10px;padding:8px;display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
      .cell{background:rgba(238,228,218,.35);border-radius:6px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:22px}
      .controls{margin-top:14px;display:grid;grid-template-columns:repeat(3,48px);gap:6px}
      button{border:none;background:#8f7a66;color:#fff;padding:10px;border-radius:8px;font-weight:600;cursor:pointer}
      button:active{transform:scale(.96)}
    </style></head><body>
      <div class="top"><strong style="font-size:26px">2048</strong><div class="score">Score: <span id="s">0</span></div></div>
      <div class="grid" id="g"></div>
      <div class="controls">
        <div></div><button onclick="mv('u')">↑</button><div></div>
        <button onclick="mv('l')">←</button><button onclick="init()">↺</button><button onclick="mv('r')">→</button>
        <div></div><button onclick="mv('d')">↓</button><div></div>
      </div>
      <script>
        let b=[],score=0;
        const cols={0:'rgba(238,228,218,.35)',2:'#eee4da',4:'#ede0c8',8:'#f2b179',16:'#f59563',32:'#f67c5f',64:'#f65e3b',128:'#edcf72',256:'#edcc61',512:'#edc850',1024:'#edc53f',2048:'#edc22e'};
        function add(){const e=[];b.forEach((v,i)=>v===0&&e.push(i));if(e.length)b[e[Math.floor(Math.random()*e.length)]]=Math.random()<.9?2:4}
        function draw(){const g=document.getElementById('g');g.innerHTML='';b.forEach(v=>{const d=document.createElement('div');d.className='cell';d.style.background=cols[v]||'#3c3a32';d.style.color=v>4?'#f9f6f2':'#776e65';d.textContent=v||'';g.appendChild(d)});document.getElementById('s').textContent=score}
        function slide(r){let a=r.filter(Boolean);for(let i=0;i<a.length-1;i++){if(a[i]===a[i+1]){a[i]*=2;score+=a[i];a[i+1]=0}}a=a.filter(Boolean);while(a.length<4)a.push(0);return a}
        function mv(d){const prev=b.join();for(let i=0;i<4;i++){let r=[];for(let j=0;j<4;j++)r.push(d==='l'||d==='r'?b[i*4+j]:b[j*4+i]);if(d==='r'||d==='d')r.reverse();r=slide(r);if(d==='r'||d==='d')r.reverse();for(let j=0;j<4;j++){if(d==='l'||d==='r')b[i*4+j]=r[j];else b[j*4+i]=r[j]}}if(prev!==b.join()){add();draw()}}
        function init(){b=Array(16).fill(0);score=0;add();add();draw()}
        window.addEventListener('keydown',e=>{const m={ArrowUp:'u',ArrowDown:'d',ArrowLeft:'l',ArrowRight:'r'};if(m[e.key]){e.preventDefault();mv(m[e.key])}});
        init();
      </script></body></html>`,
  },
  {
    id: 'demo-synth',
    name: 'Pocket Synth',
    packageName: 'io.droidpocket.synth',
    version: '1.3.0',
    description: 'Low-latency WebAudio synthesizer pad with zero background memory overhead.',
    iconBg: '#1D4ED8',
    estimatedRamMb: 22,
    permissions: ['android.permission.MODIFY_AUDIO_SETTINGS'],
    html: `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
      *{box-sizing:border-box;font-family:system-ui,sans-serif;user-select:none}
      body{margin:0;background:#0f172a;color:#f8fafc;padding:20px;display:flex;flex-direction:column;min-height:100vh;justify-content:space-between}
      h2{margin:0 0 4px;font-size:18px}p{margin:0;color:#94a3b8;font-size:12px}
      .pads{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:20px 0}
      button.pad{height:76px;border:1px solid #334155;border-radius:12px;background:#1e293b;color:#e2e8f0;font-weight:600;font-size:14px;cursor:pointer;transition:transform .08s,background .1s}
      button.pad:active{transform:scale(.95);background:#16a34a;color:#fff}
      .wave{display:flex;gap:8px}
      .wbtn{flex:1;padding:8px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#cbd5e1;font-size:12px;cursor:pointer}
      .wbtn.on{background:#16a34a;border-color:#16a34a;color:#fff}
    </style></head><body>
      <div><h2>Pocket Synth</h2><p>Tap keys to trigger oscillators</p></div>
      <div class="pads" id="pads"></div>
      <div class="wave" id="waves"></div>
      <script>
        let ctx,wave='triangle';
        const notes=[['C4',261.63],['D4',293.66],['E4',329.63],['G4',392.00],['A4',440.00],['C5',523.25],['D5',587.33],['E5',659.25],['G5',783.99]];
        function play(freq){ctx=ctx||new (window.AudioContext||window.webkitAudioContext)();const o=ctx.createOscillator(),g=ctx.createGain();o.type=wave;o.frequency.value=freq;g.gain.setValueAtTime(.22,ctx.currentTime);g.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+.45);o.connect(g);g.connect(ctx.destination);o.start();o.stop(ctx.currentTime+.46)}
        const p=document.getElementById('pads');notes.forEach(([n,f])=>{const b=document.createElement('button');b.className='pad';b.textContent=n;b.onclick=()=>play(f);p.appendChild(b)});
        const w=document.getElementById('waves');['triangle','sine','sawtooth','square'].forEach(t=>{const b=document.createElement('button');b.className='wbtn'+(t===wave?' on':'');b.textContent=t;b.onclick=()=>{wave=t;document.querySelectorAll('.wbtn').forEach(x=>x.classList.remove('on'));b.classList.add('on')};w.appendChild(b)});
      </script></body></html>`,
  },
  {
    id: 'demo-convert',
    name: 'Unit Studio',
    packageName: 'com.droidpocket.units',
    version: '1.0.8',
    description: 'Fast offline measurement converter for length, mass, temperature, and storage.',
    iconBg: '#0F766E',
    estimatedRamMb: 18,
    permissions: [],
    html: `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
      *{box-sizing:border-box;font-family:system-ui,sans-serif}
      body{margin:0;background:#f8fafc;color:#0f172a;padding:18px}
      h2{margin:0 0 14px;font-size:18px}
      label{display:block;font-size:12px;color:#475569;margin:10px 0 4px}
      input,select{width:100%;padding:10px 12px;border:1px solid #cbd5e1;border-radius:8px;font-size:15px;background:#fff}
      .out{margin-top:16px;padding:14px;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px}
      .val{font-size:24px;font-weight:700;color:#0f766e;font-variant-numeric:tabular-nums}
    </style></head><body>
      <h2>Unit Studio</h2>
      <label>Category</label>
      <select id="cat" onchange="calc()"><option value="data">Storage (MB / GB)</option><option value="temp">Temperature (°C / °F)</option><option value="len">Length (km / mi)</option></select>
      <label>Input Value</label>
      <input id="inp" type="number" value="512" oninput="calc()" />
      <div class="out"><div style="font-size:12px;color:#64748b" id="lbl">Result</div><div class="val" id="res">0.50 GB</div></div>
      <script>
        function calc(){const c=document.getElementById('cat').value,v=parseFloat(document.getElementById('inp').value)||0,r=document.getElementById('res'),l=document.getElementById('lbl');
        if(c==='data'){l.textContent=v+' MB in Gigabytes';r.textContent=(v/1024).toFixed(3)+' GB'}
        else if(c==='temp'){l.textContent=v+' °C in Fahrenheit';r.textContent=((v*9/5)+32).toFixed(1)+' °F'}
        else{l.textContent=v+' km in Miles';r.textContent=(v*0.621371).toFixed(3)+' mi'}}
        calc();
      </script></body></html>`,
  },
];

/**
 * Generates a real valid .apk ZIP archive containing AndroidManifest.xml, classes.dex stub,
 * PNG launcher icon, and assets/www/index.html so users can test real APK file drag-and-drop.
 */
export async function buildDemoApkBlob(template: DemoApkTemplate): Promise<Blob> {
  const zip = new JSZip();
  const manifestXml = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
  package="${template.packageName}"
  android:versionCode="1"
  android:versionName="${template.version}">
  <uses-sdk android:minSdkVersion="24" android:targetSdkVersion="34" />
  ${template.permissions.map((p) => `<uses-permission android:name="${p}" />`).join('\n  ')}
  <application android:label="${template.name}" android:icon="@mipmap/ic_launcher">
    <activity android:name="${template.packageName}.MainActivity" android:exported="true" />
  </application>
</manifest>`;

  zip.file('AndroidManifest.xml', manifestXml);
  zip.file('classes.dex', new Uint8Array([0x64, 0x65, 0x78, 0x0a, 0x30, 0x33, 0x35, 0x00]));
  zip.file('assets/www/index.html', template.html);

  // Create a crisp 96x96 PNG launcher icon
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = template.iconBg;
    ctx.beginPath();
    ctx.roundRect(0, 0, 96, 96, 22);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 42px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(template.name.slice(0, 2).toUpperCase(), 48, 50);
    const pngBlob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
    if (pngBlob) {
      zip.file('res/mipmap-xxhdpi/ic_launcher.png', pngBlob);
    }
  }

  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}
