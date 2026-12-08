// Copies the version in package.json (the only place to change it) into the
// Windows app's metadata. Android reads package.json itself (app/build.gradle).
// Runs before every desktop build, and from `npm version`.
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const { version } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
const file = new URL('desktop/wails.json', root);
const text = readFileSync(file, 'utf8');
const wails = JSON.parse(text);

if (wails.info.productVersion !== version) {
  wails.info.productVersion = version;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  writeFileSync(file, JSON.stringify(wails, null, 2).replace(/\n/g, eol) + eol);
  console.log(`desktop/wails.json -> ${version}`);
}
