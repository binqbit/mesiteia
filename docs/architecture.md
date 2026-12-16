# How the parts fit together

A person’s notes answer “What do I know?” A standup has a narrower question. Can the adapter work start today? Each assistant can contribute only the wording its owner approved for this project and this teammate.

## Two ways into the same application

```mermaid
flowchart TB
  Local["Local web app"] -->|Demo session| API["NestJS API"]
  Hosted["Jira Custom UI"] --> Resolver["Forge resolver"]
  Resolver -->|Read as each participant| Jira["Jira Cloud"]
  Resolver -->|Signed commands| API
  API -->|Private notes, grants, work| DB[("PostgreSQL")]
  API -->|When enabled| AI["OpenAI"]
  DB -->|Due work| Worker["Job runner"]
  Worker -->|Job ID| Kafka["Kafka"]
  Kafka --> Worker
  Worker -->|Standup result| DB
```

The [one-command demo](run.md) runs the API, job runner and an embedded PostgreSQL engine on the same computer. The runner takes IDs directly from the work table. The [full stack](compose.md) runs the worker in its own process and sends the IDs through Kafka. Both paths use the same tables, permission checks and standup logic.

In local mode, the landing page opens without reading a notebook. **Log in** starts a guest session for Alder or Birch. A short-lived, HttpOnly cookie identifies the session on the server. Each workspace has separate issues, notes, permissions, schedules and plans. Switching projects preserves the selected person. Switching people, switching projects or logging out invalidates the old session and ends any call. A stale tab cannot send a draft to another workspace. The local sessions expire after 24 hours or a server restart. Anyone with access to this demo can choose either person.

In [Jira](jira.md), the Forge resolver identifies a configured account and checks the linked work as both participants. The API verifies the Forge token, signed request, audience, site, binding, timestamp and single-use nonce before it accepts a command. Each installation and pair of participants and tasks has separate data. Missing issue access hides the discussion and plan. The owner can still withdraw or delete a note when the issue reads fail.

## How a conversation becomes a note

A typed update, a selected excerpt or a [voice turn](voice.md) starts in the assistant. Local rules can answer questions about the linked work, recognize a few facts, and save an explicit “Remember …” note. A funded workspace can use OpenAI for conversation. The model has no operation that grants permission or writes to Jira.

A private note has an owner, source, timestamp and a preview. Only a small set of project statements and weekday availability can enter that preview. The owner can review the wording and approve it for one, eight or 24 hours. Editing creates a new private revision. Sharing must be approved again. Ambiguous or unrecognized details stay out of the discussion.

The browser keeps the conversation on screen. Mesiteia does not store a chat log, file or audio recording. A paid follow-up can use the previous typed exchange if the owner, workspace, notes, work and plan still match. If the context changes while OpenAI is answering, the server accounts for usage and discards the late reply.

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
| [apps/web](../apps/web) | React screens, session navigation, theme, temporary chat, privacy notice and media controls. |
| [apps/backend](../apps/backend) | NestJS routes, identity checks, request validation, command handling, provider calls and spending controls. |
| [apps/worker](../apps/worker) | Kafka connection, subscription, delivery and shutdown. |
| [apps/forge](../apps/forge) | Jira page, resolver, delegated read checks and application packaging. |
| [libs/common](../libs/common) | Shared TypeScript contract, Jira binding and request signing rules. |
| [libs/assistant](../libs/assistant) | Memory, privacy, local conversation, standup and personal plan decisions. |
| [libs/database](../libs/database) | PostgreSQL transactions, migrations, workspace persistence and receipts. |
| [libs/jobs](../libs/jobs) | Scheduled work, delivery leases, retries and completion. |
| [infra](../infra) | Container build, database bootstrap and optional runtime profiles. |

The HTTP layer translates requests. A command coordinates the steps. Domain functions decide whether an action is permitted and what it changes. Storage and provider adapters own the details of their protocols. Each executable chooses its dependencies at startup.

## Recovery and limits

A workspace transaction records the command receipt, state change and pending job together. One row lock serializes changes to the small two-person workspace. A delivery lease lets another attempt recover a job if the sender stops. A consumer locks the job and checks the meeting revision and expiry before writing. Saving the outcome and marking the job complete happen together. A duplicate delivery has no second effect.

Private notes stay in the workspace database. Kafka receives only the job identifier. The worker never receives a Jira or OpenAI credential. A funded operation reserves allowance before the provider call, releases the database lock during the call and records usage on return. The [run guide](run.md#enable-openai) explains how unknown charges are handled.

This build coordinates one configured dependency. Team discovery, unsolicited calls, productivity predictions, permanent weekly reports and publishing a recap to Jira are outside the running workflow. The [product story](how-it-works.md) describes how the wider assistant could work.
