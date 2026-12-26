import {readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

// Bind each worker to this exact production shell, including Vite's hashed assets.
const files = ['index.html', 'manifest.webmanifest', 'ball-192.png', 'ball-512.png',
  ...readdirSync('dist/assets').filter(name => /\.(js|css)$/.test(name)).map(name => 'assets/' + name)];
const worker = readFileSync('src/sw.js', 'utf8');
const hash = createHash('sha256').update(worker);
for (const file of files) hash.update(file).update(readFileSync('dist/' + file));
const paths = files.map(file => file === 'index.html' ? '/' : '/' + file);
writeFileSync('dist/sw.js', 'const version = "' + hash.digest('hex') + '";\n' +
  'const paths = ' + JSON.stringify(paths) + ';\n' + worker);
