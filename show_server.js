#!/usr/bin/env node
/*
  HBCC Production Hub server (no install, Node.js only, works with no internet)
  Run on the Stage Manager / Production Manager laptop:

      node show_server.js                 (port 8080, PIN is made for you and remembered)
      node show_server.js 9000            (another port)
      node show_server.js --pin 4821      (choose the PIN)

  Keep these files in ONE folder:  show_server.js  core.js  HBCC_Cue_Player.html  hub.html  script_linked.json

  What it does
   - relays the stage manager's playhead, cue "fired" state and the PM's scene highlight (as before)
   - messages, quick calls, Stand by -> Ready -> GO, "Got it" acknowledgements
   - readiness board, scene timing (planned vs actual), rehearsal notes, show report
   - remembers everything in show_data.json, so a restart or a refresh loses nothing
  It does NOT send audio. Every audio laptop plays its own local copy of the audio folder.
*/
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');

/* ---------- settings ---------- */
let PORT = +process.env.PORT || 8080, PIN_ARG = process.env.SHOW_PIN || '';
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--pin') PIN_ARG = String(argv[++i] || '');
  else if (argv[i] === '--port') PORT = +argv[++i];
  else if (/^\d{3,5}$/.test(argv[i])) PORT = +argv[i];
}
const DIR = __dirname;
const FILES = { player: 'HBCC_Cue_Player.html', hub: 'hub.html', script: 'script_linked.json' };
const DATA_FILE = path.join(DIR, 'show_data.json');
const TEAMS = ['LIGHTS', 'SOUND', 'MUSIC', 'PROJ', 'STAGE'];
const ROLES = ['PM', 'SM', ...TEAMS, 'CAM', 'VIEW', 'FREE'];
const TEAM_NAME = { LIGHTS: 'Lights', SOUND: 'Sound', MUSIC: 'Music', PROJ: 'Pro-P', STAGE: 'Set / Stage', SM: 'Stage Manager', PM: 'Production Manager', VIEW: 'Viewer', FREE: 'Unassigned' };

/* ---------- script map: global item index -> scene ---------- */
let SC = [], SCENES = [];
try {
  const sj = JSON.parse(fs.readFileSync(path.join(DIR, FILES.script), 'utf8'));
  sj.scenes.forEach(s => {
    const k = s.part + '-' + s.num;
    SCENES.push({ k, part: s.part, num: s.num, title: s.title });
    SC.push(SCENES[SCENES.length - 1]);                       // the scene heading is one item
    s.items.forEach(() => SC.push(SCENES[SCENES.length - 1]));
  });
} catch (e) { console.log('! Could not read ' + FILES.script + ' (timing by scene will be off): ' + e.message); }

/* ---------- state (saved to disk); the rules live in core.js ---------- */
const Core = require('./core.js');
const core = Core.create(SCENES, {
  sc: SC, deriveVisits: true,
  onReset: d => { try { fs.writeFileSync(path.join(DIR, 'show_backup_' + new Date().toISOString().replace(/[:.]/g, '-') + '.json'), JSON.stringify(d)); } catch (e) {} },
});
try { core.load(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))); } catch (e) { /* first run */ }
const D = core.D;
if (PIN_ARG) D.pin = PIN_ARG.replace(/\D/g, '').slice(0, 8);
if (!D.pin) D.pin = String(crypto.randomInt(1000, 10000));
let saveT = null;
function saveSoon() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    const tmp = DATA_FILE + '.tmp';
    fs.writeFile(tmp, JSON.stringify(D), err => { if (!err) fs.rename(tmp, DATA_FILE, () => {}); });
  }, 400);
}
saveSoon();

const peers = {};                    // cid -> {role,name,dev,ts,ptr}
const clients = new Set();
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
function broadcast(msg) {
  const line = 'data: ' + JSON.stringify(msg) + '\n\n';
  for (const res of clients) { try { res.write(line); } catch (e) { clients.delete(res); } }
}
const str = (v, n) => (typeof v === 'string' ? v : '').slice(0, n);

function handle(m) {                 // one inbound message -> state change -> events for everyone
  const ev = core.apply(m, Date.now());
  if (!ev) return false;
  if (m.t === 'hello') {
    const cid = str(m.id, 12) || 'anon';
    peers[cid] = { role: Core.ROLES.includes(m.role) ? m.role : 'FREE', name: str(m.name, 24), dev: str(m.dev, 8), ptr: str(m.ptr, 24), ts: Date.now() };
  }
  saveSoon();
  ev.forEach(e => broadcast(e));
  return true;
}
function snapshot() {
  const now = Date.now(), p = {};
  for (const [id, v] of Object.entries(peers)) { if (now - v.ts > 15000) delete peers[id]; else p[id] = { ...v, age: now - v.ts }; }
  return core.snapshot(now, { peers: p });
}
const report = () => core.report(Date.now());

/* ---------- http ---------- */
const lanIps = () => { const a = []; for (const l of Object.values(os.networkInterfaces())) for (const i of l || []) if (i.family === 'IPv4' && !i.internal) a.push(i.address); return a; };
const isLoop = req => /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress || '');
function pinOK(u) {
  const a = Buffer.from(String(u.searchParams.get('pin') || '')), b = Buffer.from(D.pin);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function sendFile(res, name, type) {
  fs.readFile(path.join(DIR, name), (err, data) => {
    if (err) { res.writeHead(500, CORS); return res.end(name + ' must sit next to show_server.js'); }
    res.writeHead(200, { ...CORS, 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(data);
  });
}
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), url = u.pathname;
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }

  if (req.method === 'GET' && (url === '/' || url === '/index.html' || url === '/' + FILES.player)) return sendFile(res, FILES.player, 'text/html; charset=utf-8');
  if (req.method === 'GET' && (url === '/hub' || url === '/hub.html')) return sendFile(res, FILES.hub, 'text/html; charset=utf-8');
  if (req.method === 'GET' && url === '/join') {                       // only on the server laptop itself
    if (!isLoop(req)) { res.writeHead(403, CORS); return res.end('Open /join on the server laptop.'); }
    fs.readFile(path.join(DIR, FILES.hub), 'utf8', (err, html) => {
      if (err) { res.writeHead(500, CORS); return res.end('hub.html missing'); }
      const inj = `<script>window.__JOIN=${JSON.stringify({ pin: D.pin, port: PORT, ips: lanIps() })}</script>`;
      res.writeHead(200, { ...CORS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(html.replace('<!--JOIN-->', inj));
    });
    return;
  }

  if (url === '/favicon.ico') { res.writeHead(204, CORS); return res.end(); }
  if (!pinOK(u)) { res.writeHead(401, CORS); return res.end('PIN needed'); }   // everything below needs the show PIN

  if (req.method === 'GET' && url === '/events') {
    res.writeHead(200, { ...CORS, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write('retry: 1500\n\n');
    res.write('data: ' + JSON.stringify(snapshot()) + '\n\n');
    clients.add(res); req.on('close', () => clients.delete(res));
    return;
  }
  if (req.method === 'POST' && url === '/msg') {
    let body = '';
    req.on('data', d => { body += d; if (body.length > 12000) req.destroy(); });
    req.on('end', () => {
      try {
        handle(JSON.parse(body));
        res.writeHead(204, CORS); res.end();
      } catch (e) { res.writeHead(400, CORS); res.end('bad message'); }
    });
    return;
  }
  if (req.method === 'GET' && url === '/script') return sendFile(res, FILES.script, 'application/json; charset=utf-8');
  if (req.method === 'GET' && url === '/info') {
    res.writeHead(200, { ...CORS, 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ips: lanIps(), port: PORT, pin: D.pin }));
  }
  if (req.method === 'GET' && url === '/state') {
    res.writeHead(200, { ...CORS, 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ pos: D.pos, fired: D.fired, scene: D.scene, clients: clients.size }));
  }
  if (req.method === 'GET' && url === '/report') {
    res.writeHead(200, { ...CORS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(report());
  }
  if (req.method === 'GET' && url === '/export') {
    res.writeHead(200, { ...CORS, 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename="hbcc_show_data.json"' }); return res.end(JSON.stringify(D, null, 1));
  }
  res.writeHead(404, CORS); res.end('Not found');
});

setInterval(() => { for (const res of clients) { try { res.write(': keep-alive\n\n'); } catch (e) { clients.delete(res); } } }, 15000);

server.listen(PORT, '0.0.0.0', () => {
  const ips = lanIps();
  console.log('\nHBCC Production Hub is running.\n');
  console.log('  Show PIN:            ' + D.pin);
  console.log('  Join screen (QR):    http://localhost:' + PORT + '/join      <- open this on THIS laptop, crew scan the QR');
  console.log('  Production hub:      http://localhost:' + PORT + '/hub');
  ips.forEach(ip => console.log('  Phones/laptops use:  http://' + ip + ':' + PORT + '/hub'));
  ips.forEach(ip => console.log('  Audio laptops, in the cue player "Sync" box, type:  ' + ip + ':' + PORT + '   and PIN ' + D.pin));
  console.log('\nKeep this window open during the show. Ctrl+C to stop. Data is saved in show_data.json.\n');
});
