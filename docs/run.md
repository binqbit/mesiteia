# Run Mesiteia locally

Use Node.js 24.11 or a newer 24 LTS release with npm. Run all commands from the repository root. The first launch downloads npm packages, builds the server and web app and prepares a local PostgreSQL database using PGlite.

```sh
npm run demo
```

Prefer a desktop window? [Start Electron](desktop.md) to skip the landing page and open a separate demo notebook.

Open [the app](http://127.0.0.1:3180). If that port is occupied, set the environment variable `MESITEIA_PORT` to another free port before launching. Keep the terminal open. Press Ctrl+C to stop the app. Running the same command again restores your notes, summaries, tasks, agent messages and standups. [Readiness](http://127.0.0.1:3180/api/health) reports when the standup runner is active.

**If a server key is already configured**, the demo enables paid OpenAI chat and Realtime calls by default. Calendar summaries and standup planning can also use the allowance in the background. Previously accepted tasks may resume at startup. For a local rehearsal with all paid work paused, use `npm run demo:offline`. It uses the same saved workspace data. Both commands may download packages during setup.

## Upgrading an existing notebook

Back up important data before upgrading. The first start upgrades the database. Version 6 withdraws older automatic updates because earlier releases could miss a privacy instruction. This also retires the original automatic demo examples and invalidates earlier plans. Your notes and explicit sharing choices remain. Version 7 adds private memory across Jira projects for newly saved notes.

To repeat the first comparison in an existing demo, have Maya send “The response format is stable. The cursor is fixed.” Then have Sam send “I can use sample responses for the adapter.” Check **Shared details** for any conflicting older manual statements and run a fresh standup.

## Sign in and choose a workspace

Select **Alder** or **Birch** and choose **Log in** or **Try the demo**. Guest entry takes one click. The assistant opens as Maya on the first visit. Use the workspace name in the sidebar to switch projects or log out. On a phone, open the menu first. The profile lets you switch people. Switching ends the current chat or call and keeps saved notes in their original workspace. Reloading the workspace restores your session until it expires, you log out or the server restarts.

When voice is available, **Start a call** connects from the welcome screen. Otherwise **Write an update** puts the cursor in chat. Open the phone icon for **Voice setup**. The theme menu on either screen offers **System**, **Light** and **Dark**. The browser remembers this choice when local storage is available.

**Alder** has Maya and Sam. **Birch** adds Jo. The demo binds to this computer. Anyone with access can switch people and read their notes, messages, tasks and summaries. Use fictional examples. For authenticated accounts use the [Forge installation](jira.md).

## What to try

Try these prompts in **Assistant** with `npm run demo:offline` or a fresh checkout without a server key. The local rules recognize a small set of work updates. A browser with on-device speech already installed can also [dictate them](voice.md).

| Try this | Look for |
| --- | --- |
| “Remember I’m busy Friday because of a Birch release.” | Your agent shares “Unavailable on Friday.” The reason stays in your private note. |
| “Remember I’m busy Monday. Keep this private.” | A private note with no team update. |
| “What do you remember?” | Highlights from today and yesterday, lasting preferences or a recent monthly recap. |
| “What can I share?” | The exact wording your agent can currently use. |
| “Forget Birch” | One unambiguous match is removed. With several matches, choose the exact note in **My notes**. Speech deletion always needs a visit to the notebook. |
| “What should I work on next?” | The latest eligible plan, or a question about the linked work if a plan is missing. |
| “Ask Sam about the adapter.” | Sam’s assistant answers from his current shared updates. |
| “Tell Sam I accepted the task.” | Sam’s assistant receives a short acknowledgement. Jira stays unchanged. |
| Attach a short Markdown or text file and ask about a build | A preview lets you edit the excerpt before sending. No original file or attachment history is saved. |

### Try a language change

Type “Please reply in Ukrainian.” Then ask “What should I work on next?” The answer should still be in Ukrainian, with the original Jira title. Type “Switch to English” to switch back immediately. You can also start directly in Ukrainian or Russian. See [how voice follows your language](voice.md#which-language-will-i-hear) for the differences between local dictation and a live call.

### Review memory and sharing

Open **My notes → Memory** after asking about your next task. **Today so far** combines short chat summaries with your notes, call summaries and assignments. Expand **Chat memory** to inspect or remove a saved entry. Removal clears the chat on screen and updates the calendar. Delete any separate note, call summary or task at its own source. **New chat** clears the conversation and its language hint. Saved memories remain.

The calendar uses the time zone your browser reported on first entry as that person. Open **Yesterday**, **This week**, **This month** or **Previous month**, or ask “Show me my weekly summary.” Weeks run Monday through Sunday. To revisit an earlier day, choose the date and press **View**. For example, selecting 31 January shows that day, the week containing it, January and the previous December. A period with no saved activity stays empty. Closed summaries can change when you correct or remove a source. **Long-term memory** appears when your agent has found lasting preferences.

**My notes → Shared details** shows what teammates’ agents can use. Clear work updates, blockers and availability from chat or calls can be shared automatically for 48 hours. Include “Keep this private” in the same update to withhold it. A note you create or edit in **My notes** stays private until you choose **Preview & share**. Choose 1, 8 or 24 hours for a manual grant. **Review sharing → Withdraw sharing** stops future use and invalidates affected plans. Someone may remember an earlier answer.

Open **Standup → Agent messages** to choose a teammate and a topic, preview the standard message or read recent exchanges. Questions stay available for up to 24 hours. Answers reflect current permissions. If Sam has no confirmed update, switch to Sam and look for **For you to confirm** in his inbox. The message goes to his assistant. It sends no email or Jira comment.

### Change a standup result

Follow the [short walkthrough](../README.md#try-it-in-two-minutes). Two example notes have shared details for the first 48 hours of a new demo. As Maya, open **Standup → My talking points** to see possible updates and questions. Choose **Run standup** now to skip the wait. Read the personal plan and **Shared recap**, then expand **Team updates** and **Detailed report** to follow the questions, decisions and next steps.

Return to **Assistant** and type “Good morning” while the meeting is current. Your agent brings back the recap, questions for you and your proposed next step. You can also find this briefing under **My notes → Memory**. Switch people to compare plans. To change the handoff, have Maya send “The cursor will change.” Check the new shared wording and run standup again.

In **Jira work**, compare the simulated checks. Build 183 can pass while the target, build 184, remains unverified. Only a passing check for build 184 can prompt a human review of a live connection. No check connects a service. An accepted plan remains personal. It cannot update a Jira issue.

New workspaces have **Daily standup** enabled. The first scheduled meeting takes place at least 24 hours after the team’s first activity. The scheduler compares local hours and recent activity counts to find a quiet time, then chooses another slot roughly a day later. Recent activity can delay a meeting. The switch shows the next time when available. Anyone can turn it off to pause the team schedule. Manual runs remain available with project access.

### Reset safely

End any calls in the selected workspace first. Choose **Explore the demo → Reset demo**. Confirm to restore the example notes, permissions and schedule preferences. This clears everyone’s plans, messages, tasks and summaries in the selected workspace. The other workspace and spending ledger stay intact. Requests already sent may still cost money. The demo and automated test mode use separate data folders under the ignored `.mesiteia/` directory. A clean checkout has no personal data.

## Enable OpenAI

OpenAI is the only external AI provider. With the organizer’s permission, put `OPENAI_API_KEY` in the root `.env` and restart `npm run demo`. You can also set it in the server environment, which takes precedence. Keep the key private. The web client never needs it. See [the settings example](../.env.example).

- **Voice** becomes available with the key and sufficient allowance. Click **Start a call** and grant microphone access if asked. Voice includes transcription, a private summary and background work. Set `OPENAI_VOICE=false` to disable Realtime and pause its task worker.
- **Text** uses OpenAI when a key and sufficient allowance are available. Look for **Chat uses OpenAI**. Set `OPENAI_CHAT=false` for rule-based chat, local calendar summaries and local standup planning. This leaves Realtime calls and voice tasks available.
- **Calendar and standup** can use OpenAI when paid chat is enabled. The worker can refine closed calendar summaries against each person’s allowance and prioritize standup questions against the team reserve. With no funding, the local summaries and standup rules still work.
- **Offline** and **TEST** ignore all OpenAI credentials. The alternative `npm run demo:openai` requires an enabled feature and a key at launch.
- **Compose and Jira** require [explicit provider settings](compose.md#enable-metered-features). The defaults below apply only to the embedded demo.

The organizer can override any limit in USD, with at most six decimal places. Both demo workspaces draw on the same allowance. The standup reserve must fit below the daily and total caps.

| Variable | Local default | What it controls |
| --- | --- | --- |
| `OPENAI_FUND_USD` | $2.00 | Total allowance across the database. Restarting or changing workspace does not replenish it. |
| `OPENAI_DAILY_USD` | $2.00 | Shared daily maximum, resetting at midnight UTC. |
| `OPENAI_PERSON_USD` | $1.50 | Daily maximum for one participant across both workspaces. |
| `OPENAI_STANDUP_USD` | $0.25 | Daily team reserve for prioritizing standup questions. Private work cannot spend it. |

Each [Realtime call](voice.md) needs $1.3312 in available allowance before connecting. Mesiteia uses `gpt-realtime-2.1-mini` for speech and `gpt-4o-mini-transcribe` for the caller’s words. Chat, summaries and background tasks use `gpt-5.4-mini`. Summaries and tasks reserve funds separately. A public lookup reserves room for one web search and its returned context.

The app estimates spending from reported usage and [provider prices](https://developers.openai.com/api/docs/pricing), valuing voice tokens at conservative audio rates. Check actual charges with the organizer. If a paid request has an uncertain outcome, Mesiteia keeps the reservation for review and does not automatically repeat the request.

Paid chat can send a selected file excerpt, your first name, teammate names, issue keys, statuses, short issue summaries, the latest plan, snippets of six recent notes and highlights from calls, tasks, calendar summaries and recent agent replies. A follow-up can include one previous typed exchange and a short recap of the active topic while the relevant context still matches. The server sets `store: false` on Responses requests. See [OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data).

### Follow a task after a call

1. In a Realtime call, ask “Prepare a short test plan for staging build 184 while we talk.” Wait for the assistant to confirm acceptance. You can keep talking or hang up.
2. Open **Activity → Tasks**. The Activity button appears when you have a task or call entry. Check progress, review the result or choose **Cancel task** while work is pending. To clarify an assignment, describe the change on a call. The earlier version can no longer replace the updated result.
3. Open **Activity → Call summaries** after hanging up. A summary can take a moment. If funds run out or processing fails, there may be no summary. Mesiteia keeps no recording or raw transcript to replay.

The assistant can check an unfamiliar public term or current fact without asking again. The search uses a short query. Avoid speaking secrets or private identifiers. Review the linked sources beside a completed lookup. Private analysis can use up to four relevant note excerpts. Neither type of task can edit Jira or publish to a standup.

An owner can keep up to 20 tasks per workspace, with three in progress at once. **Delete task** removes the task and its result. A request already sent may still be charged. If a task says **Outcome unconfirmed**, ask the organizer to check usage before asking for another attempt.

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
npm run test:jira --prefix apps/web
npm run test:handoff
```

The root test command runs up to three test files at a time and disables WebAssembly tiering and code garbage collection for that process. This avoids a V8 crash seen when repeatedly opening and closing embedded databases on Node 24.22.3. The demo and deployed services keep their normal runtime settings.

The [release checks](../.github/workflows/release-checks.yml) cover the server, Electron, Forge and the isolated Compose stack. They have no publish or deployment step. The additional [two-account rehearsal](../scripts/test-handoff.ts) runs both browser profiles against a local LIVE API with synthetic Jira data and signing keys. It does not require the TEST server.

The Jira suite uses built Forge assets and a simulated host. It needs no running Jira site. The other browser and service tests can target the [Compose TEST profile](compose.md#isolate-tests). Set `PORT` for the service script and use a localhost or loopback `BASE_URL` for Playwright. Browser tests simulate provider errors, permission loss and voice events. The [audio check](voice.md#what-has-been-checked) also sends generated tones between two local browser connections without using your microphone or an OpenAI account. Follow the [Jira guide](jira.md) for the separate live installation check.
