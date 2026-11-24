# HBCC Production Hub: how to run it

Put these four files in ONE folder on the Stage Manager / Production Manager laptop (four files plus core.js):
`show_server.js`  `core.js`  `hub.html`  `HBCC_Cue_Player.html`  `script_linked.json`

1. Install Node.js once (nodejs.org). No other install, no internet needed on the night.
2. In that folder run:  `node show_server.js`   (add `--pin 4821` to choose the PIN)
3. On that laptop open `http://localhost:8080/join`. It shows a QR code and the show PIN.
4. Phones (same Wi-Fi as the laptop): scan the QR, pick name + role, done.
5. Audio laptops: open `HBCC_Cue_Player.html` as a file, Sync box: type the laptop address (printed in the server window) and the PIN.

Hub tabs: Now, Chat (calls, Got it), Script (follows the stage manager; tap a line to add a note; PM taps a scene to highlight it for everyone), Board (team readiness), Time (planned vs actual per scene), Notes (per team), More (QR, report, reset).
Stand by -> READY -> GO: the SM picks teams, each team taps READY on its phone or the player, and GO warns if anyone is not ready.
Everything is saved in `show_data.json`. Show report: More > Show report (print or save as PDF).
Phones cannot use the audio folder (browser rule on plain Wi-Fi addresses). Audio stays on the laptops.

## Rebuilding from source
`src/hub_src.html` + `src/qrcode.js` (MIT, qrcode-generator) -> `hub.html`; `src/template.html` + `src/cues.json` + `script_linked.json` -> `HBCC_Cue_Player.html` (replace the `/*QR*/`, `/*CUES*/[]` and `/*SCRIPT*/{}` markers). `tests/hub_flow_test.py` is the multi-device browser test (expects the files copied to /tmp/srv).

## Online version
`web/` is a Vercel project that runs the hub over Ably, so phones do not need the show laptop's Wi-Fi. See `web/README.md`.
