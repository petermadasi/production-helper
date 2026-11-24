# HBCC Production Hub, online version (Ably + Vercel)

Same hub as the laptop version, but phones connect over the internet. Nothing to run on the show laptop.
Status: built and tested against a stand-in for Ably (the real SDK bundle loads and exposes the expected API). Not yet confirmed end to end on a live Ably account. Do a full dry run before relying on it.

## One-time setup (about 10 minutes)

**Ably** (ably.com, free plan, no card)
1. Create an account and a new app.
2. API Keys tab: create a key. Give it the capabilities Publish, Subscribe and History, on resource `hbcc:*`. Copy the key (looks like `abc123.xyz789:secretpart`).
3. Settings > Channel rules > Add new rule. Namespace: `hbcc`. Tick "Persist all messages". Save. Without this, a phone that joins late or refreshes cannot catch up on messages, notes and timing.

**Vercel** (vercel.com)
4. Add New > Project > import `petermadasi/production-helper`, branch `ably-hub`.
5. Root Directory: `web`. Framework Preset: Other.
6. Environment Variables: `ABLY_API_KEY` = the key from step 2, `SHOW_PIN` = the PIN you want (digits).
7. Deploy. Open the URL, pick your name and role, enter the PIN. The More tab shows a QR code for the crew.

## Good to know
- Ably's free plan keeps saved messages for 1 day, so notes and planned times older than that are gone. Use More > Download data after each rehearsal.
- Free limits: 200 connections, 6 million messages a month. Playhead moves are limited to about 2 per second and presence pings run every 20 seconds, so a normal show uses a small fraction.
- Roles are not locked: anyone with the PIN can pick any role.
- The audio laptops' cue player does not speak Ably yet. It still uses the laptop server (`show_server.js`). Until that is added, the online hub shows script position set from a phone, calls, notes and timing, but cue "fired" state from the players does not appear here.
- The rules (calls, acks, notes, timing, report) live in `core.js`, shared with the laptop server, so both versions behave the same.

## SDK note
Accounts on Ably's MAU pricing must use `@ably/pubsub-device` 3.x, not the old `ably` package. `src/ably-device.min.js` is that package bundled for the browser (`AblyDevice.createClient`). To rebuild: `npm i @ably/pubsub-device esbuild`, then bundle `export { createClient } from '@ably/pubsub-device'` as an IIFE named `AblyDevice`.
