import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { readFile, mkdir, writeFile } from 'node:fs/promises';

const links = process.argv.includes('--links');
const directory = links ? 'links' : 'shared';
const output = await build({
  define: { 'import.meta.env.PMS_LINKS': JSON.stringify(links) },
  configFile: false,
  build: {
    write: false,
    modulePreload: false,
    cssCodeSplit: false,
    rollupOptions: {
      input: 'google-apps-script/shared/entry.tsx',
      output: { format: 'iife', inlineDynamicImports: true },
    },
  },
});
const bundle = output.output;
const script = bundle.find(item => item.type === 'chunk').code;
const css = bundle.find(item => item.fileName.endsWith('.css')).source;
if (bundle.length !== 2 || /<\/style/i.test(css)) throw new Error('Unexpected external assets');
// HtmlService rewrites inline JavaScript, including comment-like sequences inside strings.
// Keep a single trusted, self-contained payload and decode it before mounting React.
const packed = gzipSync(Buffer.from(script), { level: 9 }).toString('base64');
const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><style>${css}</style></head>
<body class="bg-surface-950 text-surface-100 font-sans antialiased"><div id="root">正在載入物業系統…</div>
<script>
(async function() {
  try {
    const data = Uint8Array.from(atob('${packed}'), ch => ch.charCodeAt(0));
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
    const app = document.createElement('script');
    app.textContent = await new Response(stream).text();
    document.body.appendChild(app);
  } catch (error) {
    document.getElementById('root').textContent = '無法載入物業系統，請用最新版 Chrome 或 Safari 重新開啟。';
  }
})();
</script></body></html>`;
const source = name => readFile('google-apps-script/' + name, 'utf8');
const { executionApi, ...manifest } = JSON.parse(await source('appsscript.json'));
manifest.webapp = links
  ? { access: 'ANYONE_ANONYMOUS', executeAs: 'USER_DEPLOYING' }
  : { access: 'ANYONE', executeAs: 'USER_ACCESSING' };
const server = await build({
  configFile: false, logLevel: 'error',
  build: {
    target: 'es2020', write: false,
    lib: { entry: 'google-apps-script/shared/server.ts', name: 'PmsServer', formats: ['iife'] },
  },
});
let core = server[0].output[0].code + '\n' + await source('Code.gs') + '\n' + await source('shared/History.gs');
await mkdir('dist-ssr/owner', { recursive: true });
await writeFile('dist-ssr/owner/Code.gs', core);
if (links) {
  manifest.oauthScopes = ['https://www.googleapis.com/auth/spreadsheets'];
  core = core.replace('function runPms(', 'function runPms_(');
}
const code = core + '\n' + await source(directory + '/Web.gs');
if (links) {
  const exposed = [...code.matchAll(/^function (\w+)\(/gm)].map(match => match[1]).filter(name => !name.endsWith('_'));
  if (exposed.join(',') !== 'doGet,sharedRequest') throw new Error('Unexpected public entry point');
}
const files = {
  'Code.gs': code,
  'appsscript.json': JSON.stringify(manifest, null, 2),
  'Workspace.html': html,
};
await mkdir('dist-ssr/' + directory, { recursive: true });
for (const [name, text] of Object.entries(files)) await writeFile('dist-ssr/' + directory + '/' + name, text);
