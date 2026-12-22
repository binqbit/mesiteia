# How the parts fit together

Maya's assistant can remember why she is away on Friday. To plan a handoff, Sam's assistant needs just one fact. Maya is unavailable that day. Mesiteia builds each person's private memory and the team's discussion from different inputs.

## How people open Mesiteia

```mermaid
flowchart TB
  Local["Local web app"] -->|Demo session| API["NestJS API"]
  Desktop["Electron"] -->|Local app session| API
  Rovo["Mesiteia Handoffs in Rovo"] -->|Read as the caller| Jira
  Hosted["Jira page or issue action"] --> Resolver["Forge resolver"]
  Resolver -->|Read as each participant| Jira["Jira Cloud"]
  Resolver -->|Signed commands via Forge Remote| API
  Hosted -->|When microphone policy blocks embedding| Tab["One-call tab"]
  Tab -->|One-time grant and call setup| API
  API -->|Workspace data| DB[("PostgreSQL")]
  API -->|Chat and call setup| AI["OpenAI"]
  DB -->|Due work| Worker["Job runner"]
  Worker -->|Standup ID| Kafka["Kafka"]
  Kafka --> Worker
  Worker -->|Results| DB
  Worker -->|Tasks, calendar summaries and standup priorities| AI
```

The [local demo](run.md) runs the API, job runner and an embedded PostgreSQL engine in one process. It delivers standup jobs directly. The [Compose stack](compose.md) runs the worker separately and sends only standup IDs through Kafka. Both read private assignments and calendar work directly from PostgreSQL. The OpenAI paths are optional.

**In the demo**, the landing page opens without reading a notebook. **Log in** starts a guest session for Alder or Birch. Alder has Maya and Sam. Birch adds Jo. A server-side session and an HttpOnly cookie identify the current workspace and person. Switching ends the current call, invalidates the old session and keeps a stale tab from submitting a draft to another workspace. Sessions expire after 24 hours or a server restart. Anyone who can use the local demo can switch people and see their records.

**On [desktop](desktop.md)**, Electron opens the same React screen directly in Alder. A separate utility process runs the embedded service on a random loopback port. A per-launch credential travels over the parent channel and is added to same-origin requests by the main process. Ordinary tabs cannot use the desktop session. The renderer has no Node access. Only the main frame can request audio. External HTTPS links require confirmation. The profile has a separate database and budget.

**In [Jira](jira.md)**, a [global page](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-global-page/) and an [issue action](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-issue-action/) open the same React application. The resolver identifies the installation and signed-in account from Forge. The global page searches the viewer's recent open assignments and blocking links. The issue action uses the issue key and immutable ID from the Forge context and re-reads that issue as the caller. A single verified two-person match can skip the picker. Only the selected pair, participants and an optional backup are needed for the assistant. An existing site can keep a [fixed roster](jira.md#existing-fixed-teams).

**In Rovo**, [Mesiteia Handoffs](jira.md#try-the-rovo-agent) uses a separate [Forge action](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/). It checks open assignments, follows one hop and verifies the same link in both directions as the caller. The action returns verified key pairs and direction, the caller’s task, a suggested first check and an indication of partial results. It favors an assigned issue with work on both sides of the dependency, then the largest number of direct downstream tasks. No code path from this action opens an assistant session or reads memory. The [Rovo bridge](https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/rovo/) opens chat conversations. Mesiteia uses WebRTC for live audio and keeps its private call tools on the API.

For **Open private assistant**, the browser selects a mode. Forge signs the verified account and an empty task list. The server derives a separate notebook for that account, site and installation. Both the resolver and the API reject team actions there. The same account uses one allowance across its private conversations and team handoffs.

For a handoff, the browser receives an encrypted selection bound to that installation, site and account. The resolver checks the selection and reads both linked tasks as the viewer and as each other participant. It compares the issue IDs, assignees, statuses, link ID and direction. A completed task closes a discovered handoff. Only the integrator can choose a backup. The sole Jira scope is `read:jira-work` with delegated reads. The worker has no Jira access.

The resolver signs the exact command bytes and calls the API using [Forge Remote](https://developer.atlassian.com/platform/forge/remote/). The API verifies the [Forge Invocation Token](https://developer.atlassian.com/platform/forge/remote/essentials/), including the issuer, audience, lifetime, app, environment, installation and Jira cloud context. It checks any supplied principal against the resolver's actor. The second signature binds the actor, role and observations even when a backend invocation has no principal. The API rejects stale commands and reserves each nonce once. Retried mutations with the same request ID use a separate one-day deduplication record.

A discovered workspace is keyed by installation, site, issue keys, immutable issue IDs and both assignees. Each participant's role scopes their notes. Reassignment creates a separate workspace. The backup is a private planning option and does not change this identity. When both issues belong to one person, that account can rehearse both roles. It cannot switch into another person's notebook.

If a participant loses issue access, the shared work, discussions, messages and plans disappear on the next access check. An identified owner can still withdraw or delete a note when issue reads fail. The worker uses the saved roster and current sharing permissions. The app checks Jira access when serving protected results. No agent writes to Jira.

## From conversation to private memory

**Language** follows the speaker across chat and calls. The server uses a local detector on typed messages and on speech text already available for the recap. For each chat the browser holds a language code, a flag for a first guess and counters for a possible switch. A call processes recognition results in speech order. An ordinary reply waits up to 200 ms for the current transcription. If it arrives late, the model still hears the audio. A name, a borrowed term or several contradictory early guesses should not establish a new language. A direct request takes priority over a previous language choice. The language hint changes how an answer is phrased. Permissions and the exact work updates used in standup stay the same.

**Chat** can save a useful note or a short summary of a new exchange. The local assistant recognizes a limited set of work topics and explicit “Remember …” requests. Funded chat can use OpenAI to identify decisions, questions and preferences. A follow-up can include the last eligible typed exchange and a short description of the topic if the person, workspace and relevant context still match. The browser holds the description in memory for the current chat. The server accepts up to 400 characters and treats the description as untrusted context. A standalone language correction preserves the thread. Files and requests to skip memory end it. The server discards a late reply if that context has changed. A selected file excerpt can help answer the current question and is excluded from saved chat memory.

**Live calls** stream audio between the browser and OpenAI. The API controls tools, permissions and spending. The assistant can look up a date, find a note or delegate a task. Only a project call has the tool for contacting a colleague’s agent. The server queues background updates while the caller is speaking or a reply is pending, so an update cannot replace the user’s question. For the recap, assistant speech needs both a completed response and confirmation that playback finished. After a call, the API uses temporary speech text and confirmed actions to prepare a detailed private summary and a shorter reminder. When the call includes a team briefing or agent replies, the summary uses the caller's side and confirmed actions. A missing transcript, interruption or lack of funds can leave a call without a recap. Mesiteia keeps no audio recording, raw transcript or permanent chat log to replay.

**Background tasks** have their own private brief, version and status. The worker can select up to four matching note excerpts for analysis. A public lookup sends a short query that can reach external search providers. Checks for names, project details and private phrases can miss sensitive terms. A completed lookup requires a successful search and a usable citation. The owner can check progress in **Activity** after hanging up. Changing or cancelling an assignment prevents a late result from replacing the current version.

## The owner's calendar

A change to a note, short chat summary, completed call summary or assignment schedules a refresh for its owner. The server also checks for due work when a person opens their memory. It groups records by local date, using each person's reported time zone or the workspace default. A revised note or task contributes its latest version on its update date. Cancelled tasks drop out.

Local summaries combine dated entries, remove repeated text and favor recent information when space runs out. A week runs Monday through Sunday. A month uses its completed weeks and individual days from incomplete weeks. A week spanning January and February contributes only the relevant days to each month.

| Period | When it closes | What the optional OpenAI summary emphasizes |
| --- | --- | --- |
| Day | At the next local midnight | Decisions, reasons, corrections, assignments and open questions in order. |
| Week | At the start of Monday | Progress, repeated blockers and decisions that changed across days. |
| Month | At the start of the next month | Milestones, ongoing responsibilities and unresolved dependencies within that month. |

The worker gives each eligible closed period its own instructions. It can extract explicitly stated preferences for **Long-term memory**. If funding or a usable answer is missing, the local summary remains available. A closed period keeps its text until its sources change. Editing or deleting a source rebuilds the affected summaries and clears preferences derived from the old version. A late model response must match the current source revision before it can replace the local summary.

Chat and calls can start with short highlights from today, yesterday, this month and last month, plus preferences and recent work. **My notes → Memory** lets the owner inspect earlier dates. The current briefing and recent agent answers are retrieved separately so a time-limited team result can expire without becoming a permanent calendar entry.

## Personal memory across Jira projects

The backend derives an owner key from the verified installation, cloud ID and actor. It binds the key to the participant when that person opens a verified handoff. Two roles in a solo rehearsal and local demo identities do not participate. The separate [personal memory table](../libs/database/personal.ts) takes new note IDs only. An upgrade never imports the existing notebook.

An eligible note contributes one short preference or a standardized weekday absence. A recognized project restriction also applies to edits and to a condensed version of the note. Up to 32 recent entries are available to the owner. Availability expires from view after seven days. A private chat or call can receive up to five entries when the current handoff passes its access check. A different project cannot use these entries to authorize a team answer.

Removing an entry by ID checks its owner and leaves the source note intact. Editing or removing the source retires the earlier entry in the same transaction. An unrelated save cannot recreate an entry the owner removed.

## What teammates can learn

A note has an owner, source, timestamp and a preview of possible team wording. Local rules recognize a small vocabulary of project facts, such as a stable cursor, a blocker or a weekday absence. An automatic update from a funded conversation must also match the model's proposed wording and the owner's own words. A request to keep the update private blocks automatic sharing. Review **My notes → Shared details** to see exactly what can be used.

Automatic updates last 48 hours. A correction can replace an earlier automatic update about the same status or dependency. A note created or edited in the notebook starts private. The owner can grant access to the preview for one, eight or 24 hours. Explicit grants remain separate, so conflicting statements can trigger a question. Withdrawing a grant stops future use. It cannot erase what another person already saw.

When sharing changes, [the publisher](../libs/assistant/project-facts.ts) rebuilds the project facts in the same workspace transaction. Each entry has a participant, an exact sentence from a fixed vocabulary and a deadline. When two permissions support one statement, the later deadline applies. Withdrawal recomputes the remaining evidence and clears earlier plans and queued agendas. A version check prevents a late chat or call summary from undoing a withdrawal.

In **Agent messages**, “Ask Maya about the cursor” becomes a project topic addressed to a single roster member. Ambiguous names need clarification. The workspace records the participants, question type and time. Each view selects relevant unexpired sentences from prepared project facts. Answering a question never triggers a fresh reading of the other person’s notebook. Only the two participants can see the exchange, for up to 24 hours. Missing or conflicting evidence leaves a question for the recipient. An acknowledgement such as “I accepted the task” reaches the selected assistant inside Mesiteia.

## How a standup runs

A manual request queues a meeting immediately. Automatic meetings start enabled in new workspaces and require every participant's switch to be on. The scheduler compares half-hour slots across local time zones and hourly activity counts. The first window opens at least 24 hours after the team's first activity and lasts 18 hours. Later windows begin about 20 hours after the previous run and span eight hours. Recent activity can postpone a meeting within its window. Turning off **Daily standup** pauses the shared schedule.

1. **Prepare.** At queue time the server builds a separate agenda of current statements and possible questions from the project facts. The owner can preview **My talking points**. The [standup worker](../libs/jobs/standup-worker.ts) reads just that meeting, its position, the workspace revision, scheduling roster and check status. It does not load the general project brief, private calendar, notebooks, messages or task alternatives. The same worker process also handles private assignments and summaries in separate jobs.
2. **Discuss.** Each agent gives an update. Others ask about dependencies, skip questions already answered and flag conflicts. A funded standup can send participant numbers, allowed statements and standard questions to OpenAI. The model can order the questions, select up to two for clarification and choose a focus. The server validates those choices. With no usable response, the local order applies.
3. **Coordinate.** Local rules compare the evidence. A Jira link alone establishes direction. [General handoffs](../libs/assistant/dependency.ts) can need clarification, partial delivery, help, review, verification or reconciliation. Completion on one side with a blocker on the other prompts a check of the missing work. Contract or sample evidence from the relevant owner activates API-specific questions. A stable format and cursor plus permission to use samples let Sam start testing. A changing contract puts the adapter on hold. A possible deployment problem takes priority. The shared report records the exchange, proposed next steps and who can clarify what remains open.
4. **Brief each owner.** The app presents the reason for the decision and combines the outcome with the tasks the viewer can read. Sam may get the keyboard shortcut as an alternative. A blocked teammate gets a question about what help they need. A morning greeting can bring back the latest valid recap, questions for that person and their plan unless they declined it.

A decision belongs to one person and the exact proposal they saw. A changed proposal needs a new decision. The workspace keeps the latest 30 meetings. Access lasts at most a day and ends sooner if a contributing permission expires. A roster change or an edit to active shared details invalidates earlier results.

## Recovery and limits

A transaction records the meeting and pending job together. A lease allows another worker to recover an interrupted delivery. The consumer checks the revision, roster and expiry before it saves a result. Saving the report, removing the agenda and marking the job complete happen together. A duplicate delivery cannot create another paid request for that meeting.

The [organizer's allowance](run.md#enable-openai) covers personal work and a separate daily reserve for team standups. Private calendar processing counts against the person's limit. Daily spending resets at midnight UTC. The worker reserves funds before dispatch and releases database locks during the request. It accounts for reported usage even when a changed source invalidates the result. An uncertain request retains its reservation for review. The worker can finish the standup locally.

With paid chat enabled, calendar and standup work can use OpenAI in the background. Use `npm run demo:offline` to keep both local. This build coordinates one selected dependency at a time. It does not initiate calls, predict productivity or publish reports to Jira.

## Where to make a change

| Directory | Responsibility |
| --- | --- |
| [apps/web](../apps/web) | React screens, sessions, memory, messages and media controls. |
| [apps/backend](../apps/backend) | NestJS routes, identity checks, commands, Realtime tools, chat and call summaries. |
| [apps/worker](../apps/worker) | Kafka delivery and startup of the calendar and private task workers. |
| [apps/desktop](../apps/desktop) | Sandboxed window, local service lifecycle and packaging. |
| [apps/forge](../apps/forge) | Jira page, issue action, resolver, delegated read checks and Rovo agent. |
| [libs/common](../libs/common) | Shared TypeScript contracts, Jira roster and request signing rules. |
| [libs/assistant](../libs/assistant) | Personal context, disclosure, agent messages, scheduling, discussion and plans. |
| [libs/database](../libs/database) | Transactions, migrations, calendar sources, workspace persistence and receipts. |
| [libs/jobs](../libs/jobs) | Standup delivery, summaries, private tasks, response checks and the spending ledger. |
| [infra](../infra) | Container builds, database bootstrap and optional runtime profiles. |

[Follow the example](how-it-works.md) · [Review privacy](privacy.md) · [Run locally](run.md)
