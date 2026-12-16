# How the parts fit together

A person’s notes answer “What do I know?” A standup has a narrower question. Can the adapter work start today? Each assistant can contribute only the wording its owner approved for this project and this teammate.

## Two ways into the same application

```mermaid
flowchart TB
  Local["Local web app"] -->|Demo session| API["NestJS API"]
  Hosted["Jira Custom UI"] --> Resolver["Forge resolver"]
  Resolver -->|Read as each participant| Jira["Jira Cloud"]
  Resolver -->|Signed commands| API
  API -->|Workspace data| DB[("PostgreSQL")]
  API -->|Calls and chat| AI["OpenAI"]
  DB -->|Due work| Worker["Job runner"]
  Worker -->|Standup ID| Kafka["Kafka"]
  Kafka --> Worker
  Worker -->|Results| DB
  Worker -->|Private tasks| AI
```

The [one-command demo](run.md) runs the API, job runner and an embedded PostgreSQL engine in one process. The [full stack](compose.md) runs the worker separately and delivers standup IDs through Kafka. Both setups read private tasks directly from PostgreSQL. The OpenAI paths in the diagram are optional.

In local mode, the landing page opens without reading a notebook. **Log in** starts a guest session for Alder or Birch. A short-lived, HttpOnly cookie identifies the session on the server. Each workspace has separate issues, notes, permissions, schedules and plans. Switching projects preserves the selected person. Switching people, switching projects or logging out invalidates the old session and ends any call. A stale tab cannot send a draft to another workspace. The local sessions expire after 24 hours or a server restart. Anyone with access to this demo can choose either person.

In [Jira](jira.md), the Forge resolver identifies a configured account and checks the linked work as both participants. The API verifies the Forge token, signed request, audience, site, binding, timestamp and single-use nonce before it accepts a command. Each installation and pair of participants and tasks has separate data. Missing issue access hides the discussion and plan. The owner can still withdraw or delete a note when the issue reads fail.

## How a conversation becomes a note

A typed update, a selected excerpt or a [voice turn](voice.md) starts in the assistant. Local rules can answer questions about the linked work, recognize a few facts, and save an explicit “Remember …” note. A funded workspace can use OpenAI for conversation. The model has no operation that grants permission or writes to Jira.

A private note has an owner, source, timestamp and a preview. Only a small set of project statements and weekday availability can enter that preview. The owner can review the wording and approve it for one, eight or 24 hours. Editing creates a new private revision. Sharing must be approved again. Ambiguous or unrecognized details stay out of the discussion.

The browser keeps the chat on screen. Mesiteia does not store a chat log, uploaded file, audio recording or raw transcript. A paid follow-up can use the previous typed exchange if the owner, workspace and relevant context still match. If that context changes while OpenAI is answering, the server accounts for usage and discards the late reply.

## How the assistant keeps talking while it works

**During a Realtime call**, the browser exchanges audio with OpenAI. The API keeps tool access and spending decisions on the server. The assistant gets a compact view of the current work, recent calls and outstanding tasks. It can request relevant notes or summary excerpts as needed. A request such as “speak more quietly” sends a playback adjustment to this call’s browser.

**When the caller delegates a task**, the API saves a short private brief before confirming acceptance. A worker picks up that version independently. For analysis it selects up to four matching note excerpts. For a public lookup it sends only a short query to the search model. The app checks for participant names, project details, issue keys and phrases copied from private notes, call reminders, recalled summary excerpts and private analysis. These checks can miss sensitive terms. Completed searches require a successful search and at least one usable citation.

**When a result arrives**, the server checks that the task version is still current. Changing or cancelling a task prevents an old answer from replacing the new state. Editing or deleting a source note clears dependent results. The live assistant receives task updates and decides when to mention them. The owner can ask for progress or open **Activity** after the call.

**After a call**, the API uses temporary speech text and confirmed actions to prepare a detailed private summary and a short reminder for future conversations. This step depends on available funds and a usable transcript or action record. The text of the conversation stays in memory only during processing. Deleting the summary leaves separately saved notes and tasks in place.

## What the agents decide

A manual request or the shared schedule creates a meeting. The worker checks current permissions on the contributions. Sam’s agent asks about the format and then the pagination cursor. Maya’s agent can answer with approved statements or leave a question open. This first workflow uses explicit decision rules so that a reviewer can change one input and reproduce the outcome.

| What the agents find | What changes |
| --- | --- |
| Stable format and cursor, with sample data allowed | Sam can work with samples. Maya still needs to verify the target. |
| A confirmed change to the contract | Sam can take an available independent task. Maya never sees that private alternative. |
| Conflicting, missing or expired updates | The agents ask for clarification or mark the old result out of date. |
| A possible deployment problem | The team sees a request to verify the build. The original admission stays private. |

The meeting keeps the allowed discussion, a short recap and the outcome. A personal plan is prepared for the current viewer from the outcome and the tasks they can still read. Acceptance is tied to the exact proposal and its owner. A changed proposal needs a new decision. Editing or withdrawing shared information invalidates the meeting. The app keeps the latest 30 meetings. A report is usable for at most one day and expires sooner if a contributing permission ends.

## Where to make a change

| Directory | Responsibility |
| --- | --- |
| [apps/web](../apps/web) | React screens, session navigation, theme, chat, private activity and media controls. |
| [apps/backend](../apps/backend) | NestJS routes, identity checks, commands, Realtime tools, chat and call summaries. |
| [apps/worker](../apps/worker) | Standup delivery through Kafka and the private task runner in Compose. |
| [apps/forge](../apps/forge) | Jira page, resolver, delegated read checks and application packaging. |
| [libs/common](../libs/common) | Shared TypeScript contract, Jira binding and request signing rules. |
| [libs/assistant](../libs/assistant) | Memory, privacy, local conversation, standup and personal plan decisions. |
| [libs/database](../libs/database) | PostgreSQL transactions, migrations, workspace persistence and receipts. |
| [libs/jobs](../libs/jobs) | Standup scheduling and delivery, private task execution, response checks and the shared spending ledger. |
| [infra](../infra) | Container build, database bootstrap and optional runtime profiles. |

The HTTP layer translates requests. A command coordinates the steps. Domain functions decide whether an action is permitted and what it changes. Storage and provider adapters own the details of their protocols. Each executable chooses its dependencies at startup.

## Recovery and limits

A workspace transaction records a standup request, its receipt and the pending job together. A delivery lease lets another attempt recover a job if the sender stops. A consumer locks the job and checks the meeting revision and expiry before writing. Saving the outcome and marking the job complete happen together. A duplicate delivery has no second effect.

Private tasks survive hangup. The worker records which inputs it selected and reserves funds before dispatch. It releases the database lock during the provider call and accounts for usage even if the owner cancels in the meantime. After a restart, accepted and planned tasks can resume. If a paid request might already have gone out, the worker marks the outcome unconfirmed and retains the reservation for review. A lost transcript cannot be recovered to regenerate a missing summary.

Kafka receives only standup IDs. The worker has no Jira credentials. The [paid Compose overlay](compose.md#enable-metered-features) gives the API and worker access to OpenAI under one [organizer allowance](run.md#enable-openai).

This build coordinates one configured dependency. Team discovery, unsolicited calls, productivity predictions, permanent weekly reports and publishing a recap to Jira are outside the running workflow. The [product story](how-it-works.md) describes how the wider assistant could work.
