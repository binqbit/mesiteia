# Run Mesiteia locally

Use Node.js 24.11 or a newer 24 LTS release with npm. Run all commands from the repository root. The first launch downloads npm packages, builds the server and web app and prepares a local PostgreSQL database using PGlite.

```sh
npm run demo
```

Open [the app](http://127.0.0.1:3180). If that port is occupied, set the environment variable `MESITEIA_PORT` to another free port before launching. Keep the terminal open. Press Ctrl+C to stop the app. Running the same command again restores the saved notes and standups. [Readiness](http://127.0.0.1:3180/api/health) reports when the job runner is active.

**If a server key is already configured**, starting a voice call uses paid OpenAI Realtime. To keep conversations local even with credentials present, use `npm run demo:offline` instead. It uses the same saved workspace data. Both commands may download packages during setup.

## Sign in and choose a workspace

Select **Alder** or **Birch** and choose **Log in** or **Try the demo**. Guest entry takes one click. The assistant opens as Maya on the first visit. Use the workspace name in the sidebar to switch projects or log out. On a phone, open the menu first. The profile lets you switch people. Switching ends the current chat or call and keeps saved notes in their original workspace. Reloading the workspace restores your session until it expires, you log out or the server restarts.

The theme menu on either screen offers **System**, **Light** and **Dark**. The browser remembers this choice when local storage is available.

The demo binds to this computer. Anyone with access to the demo can switch roles and read either notebook. Use fictional examples. For authenticated accounts use the [Forge installation](jira.md).

## What to try

By default, typed chat uses local rules. Type these prompts in **Assistant**. A browser with on-device speech already installed can also [dictate them](voice.md).

| Try this | Look for |
| --- | --- |
| “Remember I’m busy Friday because of a Birch release.” | A private note with an availability preview that leaves Birch out. |
| “What do you remember?” | Your latest personal notes, including corrections. |
| “What can I share?” | Only active standup permissions. The preview alone gives no permission. |
| “Forget Birch” | One unambiguous match is removed. With several matches, choose the exact note in **My notes**. Speech deletion always needs a visit to the notebook. |
| “What should I work on next?” | The latest eligible plan, or a question about the linked work if a plan is missing. |
| Attach a short Markdown or text file and ask about a build | A preview lets you edit the excerpt before sending. No original file or attachment history is saved. |

### Change a standup result

Follow the [short walkthrough](../README.md#try-it-in-two-minutes). Two example notes are already shared for 24 hours on a new demo. Use **Edit** on the existing note when changing the cursor. Adding a second conflicting statement instead will ask for clarification.

In **Jira work**, compare the simulated checks. Build 183 can pass while the target, build 184, remains unverified. Only a passing check for build 184 can prompt a human review of a live connection. No check connects a service. **Review sharing → Withdraw sharing** invalidates the old discussion and plan. An accepted plan remains personal. It cannot update a Jira issue.

You can run a standup manually with access to the project. For an automatic run, switch on **Daily standup** and check the message beside it. You’ll see who still needs to join. **Scheduled** appears once both people opt in and the project is available. The server processes the standup at 09:00 UTC. If it was stopped, it picks up one overdue run on restart. Check the current wording and expiration of each shared note.

### Reset safely

Choose **Explore the demo → Reset demo**. Confirm to restore both fictional notebooks, permissions, plans and schedule preferences in the selected workspace. The other workspace stays intact. Reset leaves the spending ledger intact. The demo and automated test mode use separate data folders under the ignored `.mesiteia/` directory. A clean checkout has no personal data.

## Enable OpenAI

OpenAI is the only external AI provider. With the organizer’s permission, put `OPENAI_API_KEY` in the root `.env` and restart `npm run demo`. You can also set it in the server environment, which takes precedence. Keep the key private. The web client never needs it. See [the settings example](../.env.example).

- **Voice** becomes available with the key and sufficient allowance. Click **Start a call** and grant browser microphone access if asked. To disable Realtime, set `OPENAI_VOICE=false`.
- **Text** stays local unless you set `OPENAI_CHAT=true`. With that setting, sending a message can use paid inference. Look for **Chat uses OpenAI**.
- **Offline** and **TEST** ignore all OpenAI credentials. The alternative `npm run demo:openai` requires an enabled feature and a key at launch.
- **Compose and Jira** require [explicit provider settings](compose.md#enable-metered-features). The defaults below apply only to the embedded demo.

The organizer can override any limit in USD, with at most six decimal places. Both demo workspaces draw on the same allowance. The standup reserve must fit below the daily and total caps.

| Variable | Local default | What it controls |
| --- | --- | --- |
| `OPENAI_FUND_USD` | $2.00 | Total allowance across the database. Restarting or changing workspace does not replenish it. |
| `OPENAI_DAILY_USD` | $2.00 | Shared daily maximum, resetting at midnight UTC. |
| `OPENAI_PERSON_USD` | $1.50 | Daily maximum for one participant across both workspaces. |
| `OPENAI_STANDUP_USD` | $0.25 | Amount kept out of private spending. The current standup needs no paid inference. |

Chat uses `gpt-5.4-mini` and [Realtime calls](voice.md) use `gpt-realtime-2.1-mini`. Voice needs at least $1.3312 of available allowance per call. The app estimates spending from returned usage and [provider prices](https://developers.openai.com/api/docs/pricing). It charges voice tokens against the allowance at conservative audio rates. Its balance is an internal estimate. Check actual charges with the organizer. A request with an uncertain outcome keeps its reservation pending reconciliation. There is no automatic retry of a paid request.

When enabled, typed messages can include a selected file excerpt, your first name, issue keys, statuses, short summaries, the latest plan and snippets of six recent notes. One previous typed exchange can accompany a follow-up in the same chat if the relevant context still matches. Excerpts and speech turns do not carry over this way. The server sets `store: false` on Responses requests. See [OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data). Start a new chat to clear the onscreen conversation. Delete durable notes separately.

## Verify a checkout

The following checks need no Jira or OpenAI account. The web tests reset the isolated TEST workspace, so use a dedicated port or stop the regular demo first.

```sh
npm ci
npm run check
npm test
npm ci --prefix apps/web
npm run check --prefix apps/web
npm ci --prefix apps/forge
npm test --prefix apps/forge
npm run build --prefix apps/forge
npm run demo:test
```

Wait for the TEST server to start. From a second terminal in the same checkout, run the service checks. The browser suite uses Playwright Chromium. Install that browser once or set `CHROMIUM_PATH` to an existing compatible executable.

```sh
node scripts/check-stack.mjs
npm exec --prefix apps/web -- playwright install chromium
npm run test:e2e --prefix apps/web
```

The same tests can target the [Compose TEST profile](compose.md#isolate-tests). Set `PORT` for the service script and use a localhost or loopback `BASE_URL` for Playwright. Browser tests simulate provider errors, permission loss and voice events. The [audio check](voice.md#what-has-been-checked) also sends generated tones between two local browser connections without using your microphone or an OpenAI account. Follow the [Jira guide](jira.md) for the separate live installation check.
