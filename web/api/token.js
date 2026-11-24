// Vercel serverless function: checks the show PIN and hands the browser a short-lived Ably token.
// The Ably API key never reaches the browser. Needs two environment variables in Vercel:
//   ABLY_API_KEY  (appId.keyId:secret, from the Ably dashboard)
//   SHOW_PIN      (the PIN you give the crew)
const crypto = require('crypto');
const b64u = b => Buffer.from(b).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

module.exports = (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  const key = process.env.ABLY_API_KEY || '', pin = String(process.env.SHOW_PIN || '');
  if (!key.includes(':') || !pin) { res.status(500).send('Server not configured: set ABLY_API_KEY and SHOW_PIN in Vercel.'); return; }
  const q = req.query || {};
  const given = Buffer.from(String(q.pin || '')), want = Buffer.from(pin);
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) { res.status(401).send('PIN not accepted'); return; }
  const cid = String(q.cid || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 12);
  if (!cid) { res.status(400).send('Missing device id'); return; }
  const [kid, secret] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  const iat = Math.floor(Date.now() / 1000);
  const header = { typ: 'JWT', alg: 'HS256', kid };
  const claims = {
    iat, exp: iat + 3600,
    'x-ably-clientId': cid,
    'x-ably-capability': JSON.stringify({ 'hbcc:show': ['publish', 'subscribe', 'history'], 'hbcc:live': ['publish', 'subscribe'] }),
  };
  const body = b64u(JSON.stringify(header)) + '.' + b64u(JSON.stringify(claims));
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  res.setHeader('Content-Type', 'application/jwt');
  res.status(200).send(body + '.' + sig);
};
