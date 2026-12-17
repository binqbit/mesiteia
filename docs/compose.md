# Run Mesiteia with Docker Compose

This route runs the API, worker, PostgreSQL and Kafka on one machine. Use Docker Engine with the Compose plugin and run the commands from the repository root. No host Node installation, Atlassian account or model key is needed for the default demo.

```sh
docker compose up --build --wait
```

Open [Mesiteia on this computer](http://127.0.0.1:3180), choose a workspace and click **Log in**. The default Compose stack keeps AI services off even when a local key exists. If another service uses the port, choose a different one with `MESITEIA_PORT=3181 docker compose up --build --wait`. The gateway listens only on loopback. The app, database and broker use an internal network. The initial build needs network access to download images and npm dependencies.

Before updating an existing deployment, take a database backup and stop the old API and worker before migration. Review [which sharing permissions change](run.md#upgrading-an-existing-notebook). Start all services from the same revision.

## What starts

The credentials job generates separate administrator and application passwords in named volumes. The same job copies the initialization SQL into a separate volume readable by PostgreSQL even on a private checkout. PostgreSQL creates a non-superuser account for Mesiteia. A single migration job prepares the database. The API serves the web client. A small Caddy gateway connects the browser to that API without giving the default demo app an external network route.

The worker uses Kafka for standup IDs. It also maintains private daily, weekly and monthly summaries in PostgreSQL and, when Realtime is enabled, picks up private tasks there. Try **My notes → Memory** and **Standup → Agent messages**. Alder includes Maya and Sam. Birch adds Jo.

Daily standups start enabled for new projects. The scheduler waits a full day after activity begins, then looks for a quiet time across the team’s time zones. Anyone can pause the schedule in **Standup**. Choose **Run standup** to test it immediately. Clear work updates from chat or calls can be shared automatically for 48 hours. Review the wording or withdraw a shared detail in **My notes**. See [the demo walkthrough](run.md#review-memory-and-sharing).

Check [readiness](http://127.0.0.1:3180/api/health) or use the commands below. Successful one-time jobs exit with code zero. A stale worker heartbeat makes the readiness check fail.

```sh
docker compose ps --all
docker compose logs --tail 100 migrate worker api
docker compose stop
```

Allow up to a minute for an in-flight call or summary to finish during shutdown. Use the same project and settings when restarting. The database and broker retain their state. Protect their volumes and the associated password volumes together. A missing password on an existing database needs recovery. The single-node broker has no redundant copy.

## Isolate tests

Use a different project name, mode and port to keep test data separate. The API refuses a database initialized in another mode.

```sh
MODE=TEST MESITEIA_PORT=3181 docker compose -p mesiteia-test up --build --wait
MODE=TEST MESITEIA_PORT=3181 docker compose -p mesiteia-test stop
```

## Connect an authorized Jira site

Complete the [Jira configuration](jira.md) first. Use a dedicated project and an HTTPS reverse proxy that forwards `POST /forge/commands` to the loopback gateway. For a separate voice tab, also expose [the limited voice routes](jira.md#bring-up-the-live-backend) on that origin. Preserve the body and authorization headers. Keep request bodies, tokens and cookies out of logs. The following deployment is for a single review host. It still requires access controls, backups and protected TLS termination.

The API reads `FORGE_APP_ID`, `FORGE_ENVIRONMENT_ID`, `MESITEIA_API_ORIGIN`, `FORGE_BRIDGE_SIGNING_KEY` and `MESITEIA_JIRA_BINDING` from the deployment environment. Set them in the operator’s protected environment. Use `MESITEIA_JIRA_BINDING=discover` on both Forge and the API for a review link that works across Jira sites. Avoid printing the resolved Compose configuration. The LIVE overlay gives the API network access for signing key verification. With this overlay alone, the worker and database stay internal.

```sh
docker compose -p mesiteia-live -f compose.yaml -f infra/live.yaml up --build --wait
```

Keep a different project name and port for each concurrent installation.

## Enable metered features

Only use this route with explicit permission to spend real funds. A paid demo still uses fictional Jira tasks. Calls and messages can send personal input to OpenAI.

Add `-f infra/openai.yaml` after `-f compose.yaml` for DEMO, or after the LIVE overlay for Jira. Put the extra file before `up`. This grants both the API and the worker outbound network access and the same OpenAI credential and spending limits. The worker receives no Jira credentials. The database and broker stay internal. The default Compose file loads none of the Forge or provider settings.

Set `OPENAI_API_KEY`, `OPENAI_FUND_USD`, `OPENAI_DAILY_USD`, `OPENAI_PERSON_USD` and `OPENAI_STANDUP_USD` in the protected operator environment. The standup reserve must be below both the total and daily funds. Enable `OPENAI_CHAT=true` or `OPENAI_VOICE=true` only for the approved features. Both switches default to false.

Enabling chat also allows the worker to send private calendar summaries to OpenAI for refinement and use the team reserve to prioritize standup questions. The standup request uses numbered participants, shared updates and candidate questions. If chat is disabled or funding runs low, the worker prepares summaries and standups locally.

Voice enables Realtime calls, input transcription, private call summaries, analysis and public web lookups. Accepted tasks can incur charges after hangup or when a funded worker restarts. Use **Activity → Tasks** to cancel pending work. For an example and spending details, see [the local guide](run.md#enable-openai). The standalone `npm run demo` enables both chat and voice by default when a key is present. Use `npm run demo:offline` to ignore that key.
