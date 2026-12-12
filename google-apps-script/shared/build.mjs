import { build } from 'vite';
import { readFile, mkdir, writeFile } from 'node:fs/promises';

const output = await build({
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
const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><style>${css}</style></head>
<body class="bg-surface-950 text-surface-100 font-sans antialiased"><div id="root"></div>
<script>${script.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
const source = name => readFile('google-apps-script/' + name, 'utf8');
const { executionApi, ...manifest } = JSON.parse(await source('appsscript.json'));
manifest.webapp = { access: 'ANYONE', executeAs: 'USER_ACCESSING' };
const files = {
  'Code.gs': (await source('Code.gs')) + '\n' + (await source('shared/Web.gs')),
  'appsscript.json': JSON.stringify(manifest, null, 2),
  'Workspace.html': html,
};
await mkdir('dist-ssr/shared', { recursive: true });
for (const [name, text] of Object.entries(files)) await writeFile('dist-ssr/shared/' + name, text);
