#!/usr/bin/env node
/* HBCC ProPresenter bridge. Run this on the projection computer (the one running ProPresenter 7.9+).
   It serves the production hub on http://127.0.0.1:PORT, forwards everything to the real hub
   (your Vercel address, or the show laptop), and forwards /pp/... to ProPresenter's network API.
   The Pro-P person opens http://127.0.0.1:PORT and joins as "Pro-P"; when the PM fires a line,
   that page advances the slides (and anything else listed in pp_rules.json).
   No dependencies. Usage:
     node pp_bridge.js --hub https://your-app.vercel.app --pp-port 1025 [--port 3000] [--pp-host 127.0.0.1] [--rules pp_rules.json] */
const http = require('http'), https = require('https'), fs = require('fs'), path = require('path');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const HUB = arg('hub', ''), PORT = +arg('port', 3000), PPHOST = arg('pp-host', '127.0.0.1'), PPPORT = +arg('pp-port', 1025);
const RULES = path.resolve(arg('rules', path.join(__dirname, 'pp_rules.json')));
if (!HUB) { console.error('Missing --hub. Example: node pp_bridge.js --hub https://your-app.vercel.app --pp-port 1025'); process.exit(1); }
const hub = new URL(HUB), hubMod = hub.protocol === 'https:' ? https : http;
const rules = () => { try { return JSON.parse(fs.readFileSync(RULES, 'utf8')); } catch (e) { return { rules: [] }; } };

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/pp-config') {                       // the hub page asks for this to learn the bridge is here
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify(Object.assign({ bridge: 1 }, rules())));
  }
  if (u.pathname.startsWith('/pp/')) {                     // -> ProPresenter. GET only, /v1/ paths only.
    const p = u.pathname.slice(3);
    if (req.method !== 'GET' || !p.startsWith('/v1/')) { res.writeHead(403); return res.end('blocked'); }
    const r = http.request({ host: PPHOST, port: PPPORT, path: p + u.search, method: 'GET', timeout: 4000 }, pr => {
      res.writeHead(pr.statusCode, { 'Content-Type': pr.headers['content-type'] || 'application/json', 'Cache-Control': 'no-store' }); pr.pipe(res);
    });
    r.on('timeout', () => r.destroy(new Error('timeout')));
    r.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end('ProPresenter not reachable'); });
    return r.end();
  }
  const headers = Object.assign({}, req.headers, { host: hub.host }); delete headers.origin; delete headers.referer; delete headers['accept-encoding'];
  const r = hubMod.request({ protocol: hub.protocol, hostname: hub.hostname, port: hub.port || undefined, path: req.url, method: req.method, headers }, pr => {
    res.writeHead(pr.statusCode, pr.headers); pr.pipe(res);   // also carries the live /events stream of the laptop server
  });
  r.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end('Cannot reach the hub at ' + HUB); });
  req.pipe(r);
}).listen(PORT, '127.0.0.1', () => {
  console.log(`HBCC ProPresenter bridge ready.\n  Open:  http://127.0.0.1:${PORT}  (join as Pro-P)\n  Hub:   ${HUB}\n  ProPresenter API: http://${PPHOST}:${PPPORT}\n  Rules: ${RULES}`);
});
