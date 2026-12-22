# Install Mesiteia in Jira Cloud

**Review status** · Mesiteia is installed on a Jira Cloud test site in Forge Development. Production deployment, the installation link and the clean-site trial are pending. [See the evidence and outstanding checks](forge-readiness.md). If you only want to try the product with fictional data, [run the local demo](run.md).

## Start a private conversation

On a site using discovery, open **Apps → Mesiteia → Open private assistant**. You can start with an empty project. Type in **Send a message** or select **Start a call** and allow the microphone. Wait for **Mic on**, then speak. If the browser blocks the embedded call, use [Call in a new tab](voice.md#calling-from-jira).

Try “Remember that I prefer to test changes in the morning.” Check **My notes** and edit the wording. After a call, look in **Activity** for the recap. This notebook belongs to your account on this installation. It has no linked tasks, standup or team sharing. Use **Change Jira work → Choose Jira work** to start a separate conversation about a pair of tasks.

## For judges

For the team walkthrough, use a Jira Cloud test site with an administrator who can install apps and a project where you can create, assign and link two tasks. Use fictional content. The organizer supplies one **production installation link**. You need no source checkout, Forge CLI, API key or configuration file.

1. Open the organizer's link. Verify the app name, permission to read Jira work and external processing disclosure. Choose your test site and Jira, then install. Open **Apps → Mesiteia**. Sign in as yourself and allow the requested access. An empty project should offer **Open private assistant** and instructions for setting up a handoff.
2. Create **Search API** and **Search adapter** in the same project. Put both **In Progress**. From **Search API**, add the default **blocks** link to **Search adapter**. The adapter should show the inverse relationship. Leave both statuses unchanged for the rest of the test.
3. For a team test, assign the API to Alex and the adapter to Dana. Both people need app access, Browse Projects and permission to see both tasks. Use separate signed-in browser profiles. For a solo rehearsal, assign both tasks to yourself. The two role cards will be labeled **Solo rehearsal**. Both represent your account.
4. In Mesiteia, refresh the list and select the pair under **Choose a Jira handoff**. Open the API role first. Leave **Backup task** empty for the first pass. Choose **Open assistant**. For a solo rehearsal, use **Change Jira work** and select **Open … assistant** with the other task’s key. Use **Choose another handoff** to return to the full list.
5. Follow the [five-step walkthrough](codegeist.md#reviewer-walkthrough). Alex reports a stable response format and cursor. Dana starts with **Hold the adapter**. Once Dana confirms that samples will work, the plan changes to **Build the adapter with sample data**. When Alex reports a cursor change, Dana gets **Prepare adapter error tests**. Each plan explains its reason. The real service still needs verification. No Jira status, assignment, comment or issue link changes.

An optional third task lets Dana see a real alternative. Assign Dana an open, independent task in the same project, then select it as the backup. With a changing cursor, look for **Switch to independent work** and that task's key in Dana's steps. Alex should not see it in the shared report.

### Go straight to a call

Open your assigned task in the [new Jira issue view](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-issue-action/). Choose **••• → Open Mesiteia assistant**. With one eligible two-person handoff, the assistant opens on that pair. Check the keys. Press **Start a call** if live voice is available, or send a message. Only pressing the call button can start microphone capture.

If several links qualify, the list is incomplete or you own both tasks, select the handoff and role first. For a hidden or unavailable issue, use **Show my recent work**. To choose a backup, use **Change Jira work**. A fixed-team installation asks you to open the configured handoff.

### Try the Rovo agent

If [Rovo is activated](https://developer.atlassian.com/platform/forge/build-a-hello-world-rovo-agent/), select **Mesiteia Handoffs** in Rovo. From Dana’s account, ask “What is blocking APP-2?” Replace APP-2 with the adapter key. For an overview, ask “Which of my handoffs should I check?” Look for the blocking direction and a suggested first check. An assigned task that both waits on a dependency and blocks another task comes first. The number of direct downstream tasks breaks ties. This suggestion does not change Jira priorities. The agent cannot confirm a running API from a Jira link.

The [read-only action](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/) checks one assigned key or up to 20 recent open assignments and up to 20 same-project blocking links. Both issues must be open, assigned and visible to the caller. A missing result can mean a check failed. Rovo sees your question, so ask only about Jira keys there. Use the issue action for your private assistant. The standard review path works without calling Rovo.

### If the pair is missing

The picker looks at the 20 most recently updated open tasks assigned to you and up to 20 same-project blocking relationships. Jira search can lag a recent change. Check the actual assignees, issue security, link direction and exact outward label `blocks`. Refresh after Jira indexes the change. A generic link, an unassigned task or a task in the Done category does not qualify. The app never switches to demo data on a Jira error.

If the list works but the board is withheld, check both accounts' access to the app and both issues. A participant can still withdraw or delete their own information in an open workspace when Jira cannot confirm the pair. Read [what your agent shares](privacy.md) before adding work data.

## For the organizer

The [global page](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-global-page/) and the issue action serve the same React UI as the demo. A Forge function identifies the viewer and reads Jira. [Forge Remote](https://developer.atlassian.com/platform/forge/remote/) connects that function to the existing API. This keeps Jira permissions in Forge and lets the existing database, worker and voice service run beyond the lifetime of a page request. [Architecture and trust boundaries](architecture.md) explain what crosses the boundary.

### Build and check the source

Use Node.js 24 LTS (24.11 or later in the 24 series), npm and the [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/). Run these commands at the repository root. Keep the complete checkout because the resolver imports shared code from `libs/common`.

```sh
npm ci
npm ci --prefix apps/web
npm ci --prefix apps/forge
npm run check
npm test
npm test --prefix apps/forge
npm run build --prefix apps/web
npm run build --prefix apps/forge
npm exec --prefix apps/web -- playwright install chromium
npm run test:jira --prefix apps/web
npm run test:handoff
```

The browser suite hosts built assets with a simulated Jira bridge. The last command adds the Forge SDK, two browser profiles, the signed API request and the standup runner with simulated Jira and synthetic invocation tokens. It exercises three separate paths. One uses deliberate note sharing, one uses automatic updates and withdrawal, and one covers a migration with a privacy request. The regular Forge build can use example manifest values offline. The production build below rejects missing and placeholder settings. It cannot verify domain ownership or app registration.

### Register and configure production

1. Run `forge login` and `forge whoami` as the owner or authorized contributor. Reuse the registration if one exists. For a new app only, use [`forge register Mesiteia`](https://developer.atlassian.com/platform/forge/cli-reference/register/) once in a disposable copy of `apps/forge` with the `app.id` line removed and the remote origin set. Retain the generated app ARI. Deploy from the original checkout with its parameterized manifest. Re-registering creates another identity.
2. Export the two CLI values below. Run `forge environments list --json` in `apps/forge` to identify the production environment. Copy its UUID into the full environment ARI on the API. Use the same registered app UUID in both ARIs.
3. Generate a fresh 32-byte signing key per environment with `openssl rand -base64 32` directly into a protected file outside the checkout. Set `SIGNING_KEY_FILE` to its absolute path. Load the same value into the API's secret store without the trailing newline. Keep secrets out of source, build variables exposed to the browser, command history and request logs.

| Setting | Where it belongs | Value |
| --- | --- | --- |
| `FORGE_APP_ID` | CLI and API | `ari:cloud:ecosystem::app/APP_UUID` |
| `FORGE_ENVIRONMENT_ID` | API | `ari:cloud:ecosystem::environment/APP_UUID/ENVIRONMENT_UUID` |
| `MESITEIA_API_ORIGIN` | CLI and API | Public HTTPS origin of the API, with no path, credentials or trailing slash |
| `FORGE_BRIDGE_SIGNING_KEY` | Encrypted Forge runtime variable and API secret | Same base64 value on both sides |
| `MESITEIA_JIRA_BINDING` | Forge runtime and API | `discover` for all review sites. No per-site IDs or code changes. |

Keep the full environment ARI in the API settings. The [Forge Remote claim reference and JWT example](https://developer.atlassian.com/platform/forge/remote/essentials/#verifying-remote-requests) show two representations. The server accepts the configured ARI or the same environment UUID after `ari:cloud:ecosystem::environment/` in a verified token for this app. A bare UUID, different app or different environment fails.

### Bring up the LIVE backend

The API checks the registered app and matching environment identifiers, HTTPS origin, signing key and binding before it reports readiness. The production build validates the manifest values separately. Both checks still require a real installation to verify credentials and reachability.

Use the [LIVE Compose overlay](compose.md#connect-an-authorized-jira-site) on a dedicated host with protected TLS termination, backups and separate volumes. Use one API process for active calls and one-time grants. The worker and API must share the same migrated LIVE database. No public PostgreSQL, broker, admin or demo routes are required.

```sh
export MESITEIA_JIRA_BINDING=discover
docker compose -p mesiteia-live -f compose.yaml -f infra/live.yaml config -q
docker compose -p mesiteia-live -f compose.yaml -f infra/live.yaml up --build --wait
curl -fsS "http://127.0.0.1:${MESITEIA_PORT:-3180}/api/health"
```

Expect `{"ready":true}`. Point the HTTPS ingress at that loopback gateway. Forward `POST /forge/commands` with the original body, `Authorization`, `Content-Type` and `X-Mesiteia-Signature`. Disable body and credential logging. A POST with an empty JSON object and no credentials should return 403. Allow the API to retrieve [Atlassian's public signing keys](https://developer.atlassian.com/platform/forge/remote/essentials/#verifying-remote-requests). There is no Jira API token on the server.

For funded voice, also enable [the OpenAI overlay and allowances](compose.md#enable-metered-features). Allow `GET /voice/`, its assets under `/voice/` and only `POST /voice/start`, `POST /voice/controls` and `POST /voice/end` at this same origin. Preserve the browser's `Origin` and bearer header. Keep these routes free of analytics and third-party scripts. The organization pays for all review sites on this deployment from one capped fund. The text walkthrough needs none of these paid features.

### Deploy and share the link

From the repository root with the CLI settings exported, run the following on an authorized machine.

```sh
cd apps/forge
forge whoami
forge variables set -e production MESITEIA_JIRA_BINDING discover
forge variables set -e production --encrypt --read-secret-value FORGE_BRIDGE_SIGNING_KEY < "$SIGNING_KEY_FILE"
npm run build:production
forge lint -e production
forge deploy -e production
```

[Runtime variable changes](https://developer.atlassian.com/platform/forge/cli-reference/variables-set/) take effect on [deployment](https://developer.atlassian.com/platform/forge/cli-reference/deploy/). Stop on any failure. Keep the app unlicensed and outside Marketplace submission for this distribution method.

1. In the [developer console](https://developer.atlassian.com/console/myapps/), select the registered app. Choose **Distribution → Distribution controls → Edit → Sharing**. Enter accurate app and support details, save and select **Jira only**. Organization-only sharing excludes external judges. Copy the installation link. See [Atlassian's distribution instructions](https://developer.atlassian.com/platform/forge/distribute-your-apps/#start-sharing-your-app).
2. Give that exact link to an authorized tester who administers a different, clean Jira site and is not a contributor. Complete the smoke test below. Before direct distribution, [delegated reads](https://developer.atlassian.com/platform/forge/security/#user-impersonation) may require both test accounts to be app contributors.
3. Record the tested app ID, production version, revision, time and results. Keep the tested link available for judging. Enter that link, the matching App ID and the [review instructions](codegeist.md) in the submission only after validation.

## Clean-site smoke test

Use new test data and two profiles. Keep a redacted result for each row. Never capture a voice URL, bearer value, personal note, raw speech or token.

| Step | Expected observation |
| --- | --- |
| Install via the shared link on site B | Jira lists Mesiteia under Apps. It opens without a local server, site-specific setup, guest login or example tasks. |
| Prepare the pair and open as both people | Each sees their own recent tasks and the same two linked keys. An unrelated third account cannot select their pair. |
| Open **••• → Open Mesiteia assistant** on Dana’s task | The correct pair opens without typing keys or accessing the microphone. Compare it with the global page. Add a second eligible link, verify the choice appears, then remove the extra test link. |
| Check the microphone first if funded | On a fresh browser profile, use **Start a call**, allow the microphone, ask a short fictional question and confirm an audible reply. End the call, check that capture stops and look for a private summary in **Activity**. Record the device, browser and whether the reply was audible. |
| Exercise voice failure | Deny the permission in a fresh profile. Check that chat still works and no paid call starts. If the host itself disables the microphone, try **Call in a new tab**. Approve the external link, start within 45 seconds and return to Jira for notes and plans. Reloaded links must be unusable. Record this separately from embedded audio. |
| Follow the [chat walkthrough](codegeist.md#reviewer-walkthrough) | Check the private aside, approved wording, three plan titles with reasons, correction and withdrawal. Refresh after saving. Expect one note per saved revision and one report per requested run. Check Jira history for zero app writes. |
| Check an unrelated dependency | Follow the migration example in the walkthrough with fresh tasks. A completed upstream task and a blocked downstream owner should lead to **Identify what is still missing**. |
| Try [personal memory](memory.md#across-my-projects) in two projects | Use the same account with a separate teammate on two pairs. Save a short preference in one project. Check it in the other as that account, then as the teammate. Only the owner should see it. Remove the item, reload both projects and check the original note remains. |
| Test access while a plan is visible | Restrict one participant's view of the adapter or remove the link. Refresh both profiles. The protected result and exchanges should disappear. Restore access and check the link again. Use a second installation with the same account and similar issue keys to confirm no notebook crosses sites. |
| Test Rovo separately on an enabled site | Ask about the assigned adapter in **Mesiteia Handoffs**. Verify the link direction, then try a restricted pair. The action must return no restricted key or private text. Record activation, consent and the observed reply. Verify the main paths on a site without Rovo access too. |
| Test a service interruption in a controlled test environment | Temporarily block the remote on a test deployment. A protected action should clear stale work and offer recovery. Restore access and retry the read before repeating any mutation. Check for duplicate notes and jobs. |

A solo rehearsal covers the plan change only. A successful chat, local browser test or local audio loop cannot establish a live voice result. Mark untested steps explicitly.

## Existing fixed teams

A separate deployment can keep its previous binding. Set the same single-line JSON on the API and as an encrypted Forge variable in place of `discover`. Redeploy both together. This mode skips the picker and limits access to one configured site and roster. It is unsuitable for an external review link across sites.

```json
{"cloudId":"site-id","maya":"api-owner-account-id","sam":"integrator-account-id","search":"DEV-1","adapter":"DEV-2","filters":"DEV-3","shortcut":"DEV-4","members":[{"accountId":"third-account-id","name":"Jo Rivera"}]}
```

Use distinct accounts and distinct issue keys within one project. Omit `filters`, `shortcut` and `members` when unnecessary. Extra teammates need a recognizable name and access to both linked issues. Changing account order, membership, site or configured keys selects a separate workspace. Correcting a display name preserves the workspace. Fixed and discovered teams have different notebook identities. Switching modes does not migrate records.

[Back to Mesiteia](../README.md)
