// Genera docs/ (el sitio web con cuentas) a partir de index.html y web/.  Uso: node web/build.mjs [carpeta] [--emu]
import {build} from 'esbuild'; import {readFileSync as rd, writeFileSync as wr, mkdirSync, copyFileSync, existsSync} from 'node:fs'; import {dirname, join} from 'node:path'; import {fileURLToPath} from 'node:url';
const web = dirname(fileURLToPath(import.meta.url)), root = join(web, '..'), emu = process.argv.includes('--emu'), out = join(root, process.argv.slice(2).find(a => !a.startsWith('--')) || 'docs'); mkdirSync(out, {recursive: true});
let h = rd(join(root, 'index.html'), 'utf8'); const m = h.match(/<script>\n([\s\S]*?)<\/script>/), logo = h.match(/const LOGO='([^']+)'/)[1];
wr(join(out, 'app.js'), m[1]);
const csp = ["default-src 'none'", "script-src 'self' https://apis.google.com", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", 'font-src https://fonts.gstatic.com', "img-src 'self' data: blob: https://www.google.com/images/cleardot.gif", 'connect-src https://*.googleapis.com' + (emu ? ' http://127.0.0.1:9099 http://127.0.0.1:8085' : ''), 'frame-src https://*.firebaseapp.com' + (emu ? ' http://127.0.0.1:9099' : ''), "manifest-src 'self'", "base-uri 'none'", "form-action 'self'"].join('; ');
h = h.replace(m[0], () => '<script src="config.js"></script><script src="cloud.js"></script><script src="app.js"></script>')
  .replace(/<meta name="claude:search"[^>]*>\n/, () => '<meta http-equiv="Content-Security-Policy" content="' + csp + '">\n<meta name="referrer" content="strict-origin-when-cross-origin">\n<meta name="description" content="Agenda, calendario y tareas en español. Escribe como hablas y se organiza sola.">\n<link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="icon-192.png"><link rel="apple-touch-icon" href="icon-192.png">\n')
  .replace('</style></head>', () => rd(join(web, 'login.css'), 'utf8') + '</style></head>')
  .replace('<div id="app">', () => rd(join(web, 'login.html'), 'utf8').replace('LOGO', logo) + '<div id="app" hidden>');
wr(join(out, 'index.html'), h);
await build({entryPoints: [join(web, 'cloud.js')], bundle: true, minify: true, format: 'iife', target: 'es2020', legalComments: 'none', outfile: join(out, 'cloud.js')});
if (emu) wr(join(out, 'config.js'), 'window.FIREBASE_CONFIG={apiKey:"demo",authDomain:"demo-tc.firebaseapp.com",projectId:"demo-tc",appId:"x",emulator:true}'); else copyFileSync(join(web, 'config.js'), join(out, 'config.js'));
wr(join(out, 'manifest.webmanifest'), JSON.stringify({name: 'Textocalendar', short_name: 'Textocalendar', lang: 'es', start_url: './', scope: './', display: 'standalone', background_color: '#fbf5fb', theme_color: '#3b2147', icons: [192, 512].map(s => ({src: `icon-${s}.png`, sizes: `${s}x${s}`, type: 'image/png'}))}));
for (const s of [192, 512]) if (existsSync(join(web, `icon-${s}.png`))) copyFileSync(join(web, `icon-${s}.png`), join(out, `icon-${s}.png`)); wr(join(out, '.nojekyll'), '');
