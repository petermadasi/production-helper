/* HBCC show core: the rules of the production hub (messages, acks, notes, timing, report).
   Pure logic with no network or disk, so the laptop server and every browser in the online
   (Ably) version run the exact same code and end up with the same state.
   apply(m, now) changes the state and returns the events everyone should receive. */
(function (root) {
  const TEAMS = ['LIGHTS', 'SOUND', 'MUSIC', 'PROJ', 'STAGE'];
  const ROLES = ['PM', 'SM', ...TEAMS, 'CAM', 'VIEW', 'FREE'];
  const TEAM_NAME = { LIGHTS: 'Lights', SOUND: 'Sound', MUSIC: 'Music', PROJ: 'Pro-P', STAGE: 'Set / Stage', SM: 'Stage Manager', PM: 'Production Manager', CAM: 'Camera', VIEW: 'Viewer', FREE: 'Unassigned' };
  const str = (v, n) => (typeof v === 'string' ? v : '').slice(0, n);
  const okRole = r => ROLES.includes(r) ? r : 'FREE';

  function create(scenes, opts) {
    opts = opts || {};
    const SCENES = scenes.map(s => ({ k: s.k || (s.part + '-' + s.num), part: s.part, num: s.num, title: s.title }));
    const SC = (opts.sc && opts.sc.length) ? opts.sc : [];     // optional: global item index -> scene (server-side visit tracking)
    let D = fresh();
    function fresh() { return { pin: '', pos: -1, fired: {}, scene: null, messages: [], notes: [], plan: {}, ready: {}, show: { running: false, startedAt: null, endedAt: null }, visits: [], cd: null, patch: { mic: {}, src: {} }, seq: 1 }; }
    const openVisit = () => D.visits.length && D.visits[D.visits.length - 1].e == null ? D.visits[D.visits.length - 1] : null;
    function closeVisit(now) { const v = openVisit(); if (!v) return; v.e = now; if (v.e - v.s < 2000) D.visits.pop(); }
    const sceneKey = () => (D.pos >= 0 && D.pos < SC.length) ? SC[D.pos].k : null;
    function openScene(k, now) { closeVisit(now); if (k) D.visits.push({ k, s: now, e: null }); }
    const timingMsg = now => ({ t: 'timing', now, show: D.show, visits: D.visits, plan: D.plan });

    function apply(m, now) {
      if (!m || typeof m.t !== 'string') return null;
      const cid = str(m.id, 12) || 'anon';
      const who = { role: okRole(m.role), name: str(m.name, 24), cid };
      switch (m.t) {
        case 'pos': {
          if (!Number.isInteger(m.pos)) return null;
          D.pos = m.pos; const ev = [m];
          if (opts.deriveVisits && D.show.running) { const k = sceneKey(), cur = openVisit(); if (!(cur && cur.k === k)) { openScene(k, now); ev.push(timingMsg(now)); } }
          return ev;
        }
        case 'fire':
          if (typeof m.uid !== 'string' || m.uid.length > 40) return null;
          if (m.on) D.fired[m.uid] = str(m.team, 12); else delete D.fired[m.uid];
          return [m];
        case 'scene': D.scene = (typeof m.scene === 'string' && m.scene.length < 12) ? m.scene : null; return [m];
        case 'reset':
          if (opts.onReset) opts.onReset(D);
          D.fired = {}; D.pos = -1; D.scene = null; D.visits = []; D.ready = {}; D.cd = null; D.show = { running: false, startedAt: null, endedAt: null };
          return [m, timingMsg(now), { t: 'readyall', ready: D.ready }, { t: 'cd', cd: null }];
        case 'direct': {                                // PM/SM fires a script line: everyone's playhead moves and each team gets its cues
          if (who.role !== 'PM' && who.role !== 'SM') return null;
          if (!Number.isInteger(m.gi) || m.gi < 0 || m.gi > 9999) return null;
          const cues = (Array.isArray(m.cues) ? m.cues : []).slice(0, 12)
            .filter(c => c && typeof c.uid === 'string' && c.uid.length <= 40 && TEAMS.includes(c.team)).map(c => ({ uid: c.uid, team: c.team }));
          D.pos = m.gi; cues.forEach(c => { D.fired[c.uid] = c.team; });
          const ev = [{ t: 'pos', pos: m.gi, id: cid }, ...cues.map(c => ({ t: 'fire', uid: c.uid, team: c.team, on: true })),
            { t: 'direct', gi: m.gi, ts: now, by: who.name, role: who.role, cid, cues }];
          if (opts.deriveVisits && D.show.running) { const k = sceneKey(), cur = openVisit(); if (!(cur && cur.k === k)) { openScene(k, now); ev.push(timingMsg(now)); } }
          return ev;
        }
        case 'cd': {                                    // shared countdown; endsAt is on the server/Ably clock so every device agrees
          if (who.role !== 'PM' && who.role !== 'SM') return null;
          if (m.op === 'cancel') { if (!D.cd) return null; D.cd = null; return [{ t: 'cd', cd: null }]; }
          if (m.op !== 'start') return null;
          const sec = Number.isFinite(m.sec) ? Math.min(600, Math.max(1, Math.round(m.sec))) : 10;
          D.cd = { id: 'c' + D.seq++, endsAt: now + sec * 1000, sec, label: str(m.label, 60), by: who.name || who.role };
          return [{ t: 'cd', cd: D.cd }];
        }
        case 'patch': {                                 // sound patch: who is on which mic / mixer channel, and where playback comes from
          if (!['SOUND', 'PM', 'SM'].includes(who.role)) return null;
          const P = D.patch || (D.patch = { mic: {}, src: {} });
          const put = (box, key, val, max) => {
            key = str(key, 40); if (!key) return;
            const clean = {}; Object.keys(val || {}).forEach(f => { const v = str(val[f], f === 'mic' ? 24 : 12).trim(); if (v) clean[f] = v; });
            if (Object.keys(clean).length) { if (Object.keys(box).length < max || box[key]) box[key] = clean; } else delete box[key];
          };
          if (m.mic && typeof m.mic === 'object') Object.keys(m.mic).slice(0, 80).forEach(k => put(P.mic, k, m.mic[k], 80));
          if (m.src && typeof m.src === 'object') Object.keys(m.src).slice(0, 12).forEach(k => put(P.src, k, m.src[k], 12));
          return [{ t: 'patch', patch: P }];
        }
        case 'hello': return [m];

        case 'send': {
          const kind = ['msg', 'call', 'standby', 'alert', 'reply'].includes(m.kind) ? m.kind : 'msg';
          const to = (m.to === 'ALL' || ROLES.includes(m.to)) ? m.to : 'ALL';
          const text = str(m.text, 280).trim(); if (!text) return null;
          const targets = Array.isArray(m.targets) ? m.targets.filter(t => TEAMS.includes(t) || t === 'SM').slice(0, 8) : [];
          const msg = { id: 'm' + D.seq++, ts: now, kind, to, text, targets, cue: str(m.cue, 120), scene: D.scene || sceneKey() || '', from: who, acks: {}, ref: str(m.ref, 12) };
          D.messages.push(msg); if (D.messages.length > 600) D.messages.splice(0, D.messages.length - 600);
          return [{ t: 'msg', msg }];
        }
        case 'ack': {
          const msg = D.messages.find(x => x.id === m.mid); if (!msg) return null;
          const v = ['got', 'ready', 'notready'].includes(m.v) ? m.v : 'got';
          const ack = { role: who.role, name: who.name, v, ts: now };
          msg.acks[cid] = ack; return [{ t: 'ack', mid: msg.id, cid, ack }];
        }
        case 'status': {
          const role = okRole(m.role); if (!TEAMS.includes(role)) return null;
          const v = { s: ['ready', 'notready', 'help', 'none'].includes(m.s) ? m.s : 'none', note: str(m.note, 80), by: who.name, ts: now };
          D.ready[role] = v; return [{ t: 'ready', role, v }];
        }
        case 'note': {
          const n = m.n || {}; const text = str(n.text, 400).trim();
          let note = n.id ? D.notes.find(x => x.id === n.id) : null;
          if (!note) {
            if (!text) return null;
            note = { id: 'n' + D.seq++, ts: now, gi: Number.isInteger(n.gi) ? n.gi : -1, scene: str(n.scene, 12), snippet: str(n.snippet, 90), team: 'ALL', text: '', status: 'open', from: who };
            D.notes.push(note);
          }
          if (text) note.text = text;
          if (n.team && (n.team === 'ALL' || TEAMS.includes(n.team) || n.team === 'SM' || n.team === 'PM')) note.team = n.team;
          if (n.status === 'open' || n.status === 'done') { note.status = n.status; note.doneBy = n.status === 'done' ? who.name : ''; note.doneTs = n.status === 'done' ? now : 0; }
          return [{ t: 'note', note }];
        }
        case 'notedel': {
          const i = D.notes.findIndex(x => x.id === m.nid); if (i < 0) return null;
          D.notes.splice(i, 1); return [{ t: 'notedel', nid: m.nid }];
        }
        case 'plan': {
          const k = str(m.k, 12); if (!SCENES.some(s => s.k === k)) return null;
          if (m.sec == null) delete D.plan[k]; else if (Number.isFinite(m.sec) && m.sec >= 0 && m.sec < 36000) D.plan[k] = Math.round(m.sec); else return null;
          return [timingMsg(now)];
        }
        case 'scenechg':                                // online mode: the stage manager's device reports a scene change
          if (!D.show.running) return null;
          if (m.k != null && !SCENES.some(s => s.k === m.k)) return null;
          { const cur = openVisit(); if (cur && cur.k === m.k) return null; openScene(m.k || null, now); } return [timingMsg(now)];
        case 'show': {
          if (m.op === 'start' && !D.show.running) { D.show = { running: true, startedAt: D.show.startedAt || now, endedAt: null }; const k = m.k || sceneKey(); if (k && SCENES.some(s => s.k === k)) openScene(k, now); }
          else if (m.op === 'pause' && D.show.running) { closeVisit(now); D.show.running = false; }
          else if (m.op === 'end') { closeVisit(now); D.show.running = false; D.show.endedAt = now; }
          else if (m.op === 'cleartiming') { D.visits = []; D.show = { running: false, startedAt: null, endedAt: null }; }
          else return null;
          return [timingMsg(now)];
        }
        case 'clearmsgs': D.messages = []; return [{ t: 'msgsclear' }];
        default: return null;
      }
    }

    function snapshot(now, extra) {
      return { t: 'snapshot', now, pos: D.pos, fired: D.fired, scene: D.scene, hub: Object.assign({ messages: D.messages.slice(-200), notes: D.notes, plan: D.plan, ready: D.ready, show: D.show, visits: D.visits, cd: D.cd, patch: D.patch, peers: {}, scenes: SCENES }, extra || {}) };
    }

    /* ---------- report ---------- */
    const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const fmt = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
    const hhmm = t => new Date(t).toLocaleTimeString('en-CA', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    function report(now) {
      const act = {}; D.visits.forEach(v => { act[v.k] = (act[v.k] || 0) + ((v.e || now) - v.s) / 1000; });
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
  <h1>HBCC Christmas Production 2026: show report</h1><p>Heaven Came Down, Immanuel Now · generated ${new Date(now).toLocaleString('en-CA')}</p>
  <p>Show clock: started ${D.show.startedAt ? hhmm(D.show.startedAt) : 'not started'}${D.show.endedAt ? ', ended ' + hhmm(D.show.endedAt) : ''} · planned total ${fmt(tp)} · actual total ${fmt(ta)}</p>
  <h2>Scene timing</h2><table><tr><th>Scene</th><th>Title</th><th>Planned</th><th>Actual</th><th>Diff</th></tr>${rows}</table>
  <h2>Notes by team (${D.notes.filter(n => n.status === 'open').length} open)</h2>${notes || '<p>No notes.</p>'}
  <h2>Calls and stand-bys</h2><table><tr><th>Time</th><th>Type</th><th>From</th><th>To</th><th>Text</th><th>Acks</th><th>Avg reply</th></tr>${calls || '<tr><td colspan=7>None</td></tr>'}</table>`;
    }
    return { apply, snapshot, report, scenes: SCENES, get D() { return D; }, load(o) { D = Object.assign(fresh(), o); }, reset() { D = fresh(); } };
  }
  const api = { create, TEAMS, ROLES, TEAM_NAME };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.HBCCCore = api;
})(typeof self !== 'undefined' ? self : this);
