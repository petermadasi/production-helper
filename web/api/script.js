// Sends the production script to people who know the show PIN (so the script is not a public file).
const crypto = require('crypto');
const script = require('../script_linked.json');
module.exports = (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const pin = String(process.env.SHOW_PIN || ''), given = Buffer.from(String((req.query || {}).pin || '')), want = Buffer.from(pin);
  if (!pin || given.length !== want.length || !crypto.timingSafeEqual(given, want)) { res.status(401).send('PIN not accepted'); return; }
  res.status(200).json(script);
};
