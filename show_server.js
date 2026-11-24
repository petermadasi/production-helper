#!/usr/bin/env node
/*
  HBCC Production Hub server (no install, Node.js only, works with no internet)
  Run on the Stage Manager / Production Manager laptop:

      node show_server.js                 (port 8080, PIN is made for you and remembered)
      node show_server.js 9000            (another port)
      node show_server.js --pin 4821      (choose the PIN)

  Keep these files in ONE folder:  show_server.js  HBCC_Cue_Player.html  hub.html  script_linked.json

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
const ROLES = ['PM', 'SM', ...TEAMS, 'VIEW', 'FREE'];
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

/* ---------- state (saved to disk) ---------- */
let D = { pin: '', pos: -1, fired: {}, scene: null, messages: [], notes: [], plan: {}, ready: {}, show: { running: false, startedAt: null, endedAt: null }, visits: [], seq: 1 };
try { Object.assign(D, JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))); } catch (e) { /* first run */ }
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
const okRole = r => ROLES.includes(r) ? r : 'FREE';

/* ---------- timing ---------- */
const openVisit = () => D.visits.length && D.visits[D.visits.length - 1].e == null ? D.visits[D.visits.length - 1] : null;
function closeVisit() {
  const v = openVisit(); if (!v) return;
  v.e = Date.now();
  if (v.e - v.s < 2000) D.visits.pop();             // scrolled past, not played
}
function sceneKey() { return D.pos >= 0 && D.pos < SC.length ? SC[D.pos].k : null; }
function syncVisit() {
  if (!D.show.running) return false;
  const k = sceneKey(), cur = openVisit();
  if (cur && cur.k === k) return false;
  closeVisit();
  if (k) D.visits.push({ k, s: Date.now(), e: null });
  return true;
}
const timingMsg = () => ({ t: 'timing', now: Date.now(), show: D.show, visits: D.visits, plan: D.plan });

/* ---------- inbound messages ---------- */
function apply(m, ip) {
  if (!m || typeof m.t !== 'string') return false;
  const cid = str(m.id, 12) || 'anon';
  const who = { role: okRole(m.role), name: str(m.name, 24), cid };
  switch (m.t) {
    case 'pos':
      if (!Number.isInteger(m.pos)) return false;
      D.pos = m.pos; saveSoon();
      if (syncVisit()) setImmediate(() => broadcast(timingMsg()));
      return true;
    case 'fire':
      if (typeof m.uid !== 'string' || m.uid.length > 40) return false;
      if (m.on) D.fired[m.uid] = str(m.team, 12); else delete D.fired[m.uid];
      saveSoon(); return true;
    case 'scene': D.scene = (typeof m.scene === 'string' && m.scene.length < 12) ? m.scene : null; saveSoon(); return true;
    case 'reset': {
      try { fs.writeFileSync(path.join(DIR, 'show_backup_' + new Date().toISOString().replace(/[:.]/g, '-') + '.json'), JSON.stringify(D)); } catch (e) {}
      D.fired = {}; D.pos = -1; D.scene = null; D.visits = []; D.ready = {};
      D.show = { running: false, startedAt: null, endedAt: null };
      saveSoon(); setImmediate(() => { broadcast(timingMsg()); broadcast({ t: 'readyall', ready: D.ready }); }); return true;
    }
    case 'hello':
      peers[cid] = { role: who.role, name: who.name, dev: str(m.dev, 8), ptr: str(m.ptr, 24), ts: Date.now() };
      return true;

    case 'send': {                                   // message / call / standby / alert
      const kind = ['msg', 'call', 'standby', 'alert', 'reply'].includes(m.kind) ? m.kind : 'msg';
      const to = (m.to === 'ALL' || ROLES.includes(m.to)) ? m.to : 'ALL';
      const text = str(m.text, 280).trim();
      if (!text) return false;
      const targets = Array.isArray(m.targets) ? m.targets.filter(t => TEAMS.includes(t) || t === 'SM').slice(0, 8) : [];
      const msg = { id: 'm' + D.seq++, ts: Date.now(), kind, to, text, targets, cue: str(m.cue, 120), scene: D.scene || sceneKey() || '', from: who, acks: {}, ref: str(m.ref, 12) };
      D.messages.push(msg); if (D.messages.length > 600) D.messages.splice(0, D.messages.length - 600);
      saveSoon(); setImmediate(() => broadcast({ t: 'msg', msg })); return true;
    }
    case 'ack': {                                    // "Got it" / "Ready" / "Not ready"
      const msg = D.messages.find(x => x.id === m.mid); if (!msg) return false;
      const v = ['got', 'ready', 'notready'].includes(m.v) ? m.v : 'got';
      const ack = { role: who.role, name: who.name, v, ts: Date.now() };
      msg.acks[cid] = ack; saveSoon(); setImmediate(() => broadcast({ t: 'ack', mid: msg.id, cid, ack })); return true;
    }
    case 'status': {                                 // team readiness board
      const role = okRole(m.role); if (!TEAMS.includes(role)) return false;
      const v = { s: ['ready', 'notready', 'help', 'none'].includes(m.s) ? m.s : 'none', note: str(m.note, 80), by: who.name, ts: Date.now() };
      D.ready[role] = v; saveSoon(); setImmediate(() => broadcast({ t: 'ready', role, v })); return true;
    }
    case 'note': {                                   // rehearsal note (create or update)
      const n = m.n || {}; const text = str(n.text, 400).trim();
      let note = n.id ? D.notes.find(x => x.id === n.id) : null;
      if (!note) {
        if (!text) return false;
        note = { id: 'n' + D.seq++, ts: Date.now(), gi: Number.isInteger(n.gi) ? n.gi : -1, scene: str(n.scene, 12), snippet: str(n.snippet, 90), team: 'ALL', text: '', status: 'open', from: who };
        D.notes.push(note);
      }
      if (text) note.text = text;
      if (n.team && (n.team === 'ALL' || TEAMS.includes(n.team) || n.team === 'SM' || n.team === 'PM')) note.team = n.team;
      if (n.status === 'open' || n.status === 'done') { note.status = n.status; note.doneBy = n.status === 'done' ? who.name : ''; note.doneTs = n.status === 'done' ? Date.now() : 0; }
      saveSoon(); setImmediate(() => broadcast({ t: 'note', note })); return true;
    }
    case 'notedel': {
      const i = D.notes.findIndex(x => x.id === m.nid); if (i < 0) return false;
      D.notes.splice(i, 1); saveSoon(); setImmediate(() => broadcast({ t: 'notedel', nid: m.nid })); return true;
    }
    case 'plan': {                                   // planned seconds for a scene (null clears)
      const k = str(m.k, 12); if (!SCENES.some(s => s.k === k)) return false;
      if (m.sec == null) delete D.plan[k]; else if (Number.isFinite(m.sec) && m.sec >= 0 && m.sec < 36000) D.plan[k] = Math.round(m.sec); else return false;
      saveSoon(); setImmediate(() => broadcast(timingMsg())); return true;
    }
    case 'show': {
      const now = Date.now();
      if (m.op === 'start' && !D.show.running) { D.show = { running: true, startedAt: D.show.startedAt || now, endedAt: null }; syncVisit(); }
      else if (m.op === 'pause' && D.show.running) { closeVisit(); D.show.running = false; }
      else if (m.op === 'end') { closeVisit(); D.show.running = false; D.show.endedAt = now; }
      else if (m.op === 'cleartiming') { D.visits = []; D.show = { running: false, startedAt: null, endedAt: null }; }
      else return false;
      saveSoon(); setImmediate(() => broadcast(timingMsg())); return true;
    }
    case 'clearmsgs': D.messages = []; saveSoon(); setImmediate(() => broadcast({ t: 'msgsclear' })); return true;
    default: return false;
  }
}

function snapshot() {
  const now = Date.now(), p = {};
  for (const [id, v] of Object.entries(peers)) { if (now - v.ts > 15000) delete peers[id]; else p[id] = { ...v, age: now - v.ts }; }
  return { t: 'snapshot', now, pos: D.pos, fired: D.fired, scene: D.scene, hub: { messages: D.messages.slice(-200), notes: D.notes, plan: D.plan, ready: D.ready, show: D.show, visits: D.visits, peers: p, scenes: SCENES } };
}

/* ---------- report ---------- */
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
const hhmm = t => new Date(t).toLocaleTimeString('en-CA', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
function actualBy(now) { const a = {}; D.visits.forEach(v => { a[v.k] = (a[v.k] || 0) + ((v.e || now) - v.s) / 1000; }); return a; }
function report() {
  const now = Date.now(), act = actualBy(now);
  let tp = 0, ta = 0;
  const rows = SCENES.map(s => {
    const p = D.plan[s.k], a = act[s.k]; if (p) tp += p; if (a) ta += a;
    const d = p && a ? a - p : null;
    return `<tr><td>P${s.part} S${s.num}</td><td>${esc(s.title)}</td><td>${p ? fmt(p) : '–'}</td><td>${a ? fmt(a) : '–'}</td><td class="${d > 5 ? 'over' : d < -5 ? 'under' : ''}">${d == null ? '' : (d > 0 ? '+' : '−') + fmt(Math.abs(d))}</td></tr>`;
  }).join('');
  const notes = TEAMS.concat(['SM', 'PM', 'ALL']).map(t => {
    const ns = D.notes.filter(n => n.team === t); if (!ns.length) return '';
    return `<h3>${esc(TEAM_NAME[t] || 'Everyone')} <small>${ns.filter(n => n.status === 'open').length} open / ${ns.length}</small></h3><ul>` +
      ns.map(n => `<li class="${n.status}"><b>${n.scene ? 'S' + esc(n.scene) : ''}</b> ${esc(n.text)}${n.snippet ? ` <i>“${esc(n.snippet)}”</i>` : ''} <small>${esc(n.from.name || n.from.role)}${n.status === 'done' ? ' · done by ' + esc(n.doneBy) : ''}</small></li>`).join('') + '</ul>';
  }).join('');
  const calls = D.messages.filter(m => m.kind !== 'msg').map(m => {
    const acks = Object.values(m.acks);
    const lat = acks.length ? Math.round(acks.reduce((s, a) => s + (a.ts - m.ts), 0) / acks.length / 100) / 10 : null;
    return `<tr><td>${hhmm(m.ts)}</td><td>${esc(m.kind)}</td><td>${esc(TEAM_NAME[m.from.role] || m.from.role)} ${esc(m.from.name)}</td><td>${esc(m.to === 'ALL' ? 'Everyone' : TEAM_NAME[m.to] || m.to)}</td><td>${esc(m.text)}${m.cue ? ' <i>(' + esc(m.cue) + ')</i>' : ''}</td><td>${acks.length}</td><td>${lat == null ? '–' : lat + ' s'}</td></tr>`;
  }).join('');
  return `<!doctype html><meta charset="utf-8"><title>HBCC show report</title><style>
  body{font:14px/1.45 system-ui,Arial,sans-serif;max-width:900px;margin:24px auto;padding:0 16px;color:#111}h1{margin:0}h2{margin:28px 0 6px;border-bottom:2px solid #222;padding-bottom:3px}h3{margin:14px 0 4px}
  table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;padding:4px 6px;text-align:left;vertical-align:top}th{background:#f2f2f2}.over{color:#b00020;font-weight:600}.under{color:#0a7a3d;font-weight:600}
  li.done{color:#777;text-decoration:line-through}small{color:#666}@media print{body{margin:0}}</style>
  <h1>HBCC Christmas Production 2026: show report</h1><p>Heaven Came Down, Immanuel Now · generated ${new Date().toLocaleString('en-CA')}</p>
  <p>Show clock: started ${D.show.startedAt ? hhmm(D.show.startedAt) : 'not started'}${D.show.endedAt ? ', ended ' + hhmm(D.show.endedAt) : ''} · planned total ${fmt(tp)} · actual total ${fmt(ta)}</p>
  <h2>Scene timing</h2><table><tr><th>Scene</th><th>Title</th><th>Planned</th><th>Actual</th><th>Diff</th></tr>${rows}</table>
  <h2>Notes by team (${D.notes.filter(n => n.status === 'open').length} open)</h2>${notes || '<p>No notes.</p>'}
  <h2>Calls and stand-bys</h2><table><tr><th>Time</th><th>Type</th><th>From</th><th>To</th><th>Text</th><th>Acks</th><th>Avg reply</th></tr>${calls || '<tr><td colspan=7>None</td></tr>'}</table>`;
}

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
        const m = JSON.parse(body);
        if (apply(m)) {
          if (['pos', 'fire', 'scene', 'reset', 'hello'].includes(m.t)) broadcast(m);
        }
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
