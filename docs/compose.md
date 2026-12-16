# Run Mesiteia with Docker Compose

This route runs the API, worker, PostgreSQL and Kafka on one machine. Use Docker Engine with the Compose plugin and run the commands from the repository root. No host Node installation, Atlassian account or model key is needed for the default demo.

```sh
docker compose up --build --wait
```

Open [Mesiteia on this computer](http://127.0.0.1:3180). If another service uses the port, choose a different one with `MESITEIA_PORT=3181 docker compose up --build --wait`. The gateway listens only on loopback. The app, database and broker use an internal network. The initial build needs network access to download images and npm dependencies.

## What starts

The credentials job generates separate administrator and application passwords in named volumes. PostgreSQL creates a non-superuser account for Mesiteia. A single migration job prepares the database. The worker connects to Kafka and starts processing work. The API serves the web client. A small Caddy gateway connects the browser to that API without giving the demo app an external network route.

Check [readiness](http://127.0.0.1:3180/api/health) or use the commands below. Successful one-time jobs exit with code zero. A stale worker heartbeat makes the readiness check fail.

```sh
docker compose ps --all
docker compose logs --tail 100 migrate worker api
docker compose stop
```

Use the same project and settings when restarting. The database and broker retain their state. Protect their volumes and the associated password volumes together. A missing password on an existing database needs recovery. The single-node broker has no redundant copy.

## Isolate tests

Use a different project name, mode and port to keep test data separate. The API refuses a database initialized in another mode.

```sh
MODE=TEST MESITEIA_PORT=3181 docker compose -p mesiteia-test up --build --wait
MODE=TEST MESITEIA_PORT=3181 docker compose -p mesiteia-test stop
```

## Connect an authorized Jira site

Complete the [Jira configuration](jira.md) first. Use a dedicated project and an HTTPS reverse proxy that forwards only `POST /forge/commands` to the loopback gateway. Preserve the body and authorization headers. Keep request bodies, tokens and cookies out of logs. The following deployment is for a single review host. It still requires access controls, backups and protected TLS termination.

The API reads `FORGE_APP_ID`, `FORGE_ENVIRONMENT_ID`, `FORGE_BRIDGE_SIGNING_KEY` and `MESITEIA_JIRA_BINDING` from the deployment environment. Set them in the operator’s protected environment. Avoid printing the resolved Compose configuration. The LIVE overlay permits API network access for signing key verification and approved provider calls. The worker and database stay internal.

```sh
docker compose -p mesiteia-live -f compose.yaml -f infra/live.yaml up --build --wait
```

With separate authorization for metered operations, add `-f infra/openai.yaml` after the LIVE overlay and before `up`. This passes the server credential, feature switches and four spending limits only to the API. Both feature switches default to false. The base file loads none of the Forge or provider settings. Keep a different project name and port for each concurrent installation.
