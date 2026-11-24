# ProPresenter bridge (projection computer)

Lets the Pro-P person's screen advance ProPresenter slides automatically when the production manager fires a line.

## One-time setup (on the computer that runs ProPresenter 7.9 or newer)
1. ProPresenter: **Preferences → Network → Enable Network**. Note the **port** shown there.
   The **API Documentation** button on that page lists every command you can use in `pp_rules.json`.
2. Install Node.js (nodejs.org, the LTS version).
3. Copy the `bridge` folder to that computer.

## Every show
1. Open ProPresenter, load the show presentation, and click its first slide once (the "active presentation" is the one you last clicked).
2. In a terminal inside the `bridge` folder:
   `node pp_bridge.js --hub https://YOUR-APP.vercel.app --pp-port 1025`
   (use your real Vercel address and the port from step 1; add `--port 3000` to change the local port)
3. In a browser on that computer open **http://127.0.0.1:3000**, enter the PIN and join as **Pro-P**.
   Do not use the Vercel address on that computer, or the slides will not move.
4. The Pro-P screen shows a **ProPresenter** card. A green dot means connected. **Next slide** is a manual test button.

## What happens on FIRE
- Every Pro-P cue on the fired line advances one slide (cues starting with "Video ends" are skipped).
- A cue already triggered is not triggered twice. Use **Next slide** to move manually.
- Edit `pp_rules.json` to change this. Each rule has a team, an optional `match` / `skip`, and a ProPresenter API `path`.
  Music: copy the audio playlist or macro path from ProPresenter's API Documentation into the empty MUSIC rule.

## Safety
The bridge only listens on this computer (127.0.0.1) and only passes `GET /v1/...` requests to ProPresenter.
