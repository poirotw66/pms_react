import { build } from 'vite';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const output = await build({
  configFile: false,
  logLevel: 'error',
  build: {
    target: 'es2020',
    write: false,
    lib: {
      entry: 'services/validate.ts',
      name: 'PmsServer',
      formats: ['iife'],
    },
  },
});
const core = await readFile('google-apps-script/Code.gs', 'utf8');
const source =
  core.slice(core.indexOf('const TABLES'), core.indexOf('function ownerSpreadsheet_')) +
  core.slice(core.indexOf('function readTables_'), core.indexOf('function canonical_'));
const backup = await readFile('google-apps-script/backups/Owner.gs', 'utf8');
const { timeZone, runtimeVersion, dependencies } = JSON.parse(
  await readFile('google-apps-script/appsscript.json', 'utf8'),
);
await mkdir('dist-ssr/backups', { recursive: true });
await writeFile('dist-ssr/backups/Code.gs', output[0].output[0].code + '\n' + source + backup);
await writeFile(
  'dist-ssr/backups/appsscript.json',
  JSON.stringify(
    {
      timeZone,
      runtimeVersion,
      dependencies,
      oauthScopes: ['spreadsheets.readonly', 'drive', 'script.scriptapp', 'userinfo.email'].map(
        (scope) => 'https://www.googleapis.com/auth/' + scope,
      ),
    },
    null,
    2,
  ),
);
