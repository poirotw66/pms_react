import { build } from 'vite';
import { readFile, mkdir, writeFile } from 'node:fs/promises';

const output = await build({
  configFile: false,
  logLevel: 'error',
  build: {
    target: 'es2020',
    minify: false,
    write: false,
    lib: { entry: 'lib/reminders.ts', name: 'PmsReminders', formats: ['iife'] },
  },
});
const footer = await readFile('google-apps-script/reminders/Owner.gs', 'utf8');
await mkdir('dist-ssr', { recursive: true });
await writeFile('dist-ssr/OwnerReminders.gs', output[0].output[0].code + '\n' + footer);
