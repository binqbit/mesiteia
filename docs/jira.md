# Connect Mesiteia to Jira

The [local demo](../README.md) works without Atlassian accounts. This optional installation uses real Jira Cloud work items and the hosted Mesiteia API. An organizer sets it up for one site and two consenting accounts. The app reads Jira. It never posts comments, reassigns issues or changes a status.

## Try an installed app

Open **Apps → Mesiteia** in Jira. Both people should see the same linked work. Each person keeps separate notes. The integrator can also see their own available alternatives. Mesiteia drops an alternative when it reaches Jira’s Done category, even if the workflow calls that status “Shipped”. Enter a short update, review which facts can leave the notebook and start a standup. Change the cursor answer without changing Jira and compare the proposed next steps. Team results stay in Mesiteia.

If the dependency disappears, check that both people can open both work items and that the assignment and link still match. Private withdrawal and deletion remain available when a Jira read fails. A setup or identity error blocks the connection. There is no automatic switch to fictional data.

## Prepare a review site

1. Choose a test project. Ask both people to approve the use of their Jira accounts for this scenario, including fresh access checks while their teammate is using the app. Use fictional task content. Jira issue summaries, status, keys and visible display names are sent to the configured backend. The personal assistant also sends the user's own input there.
2. Assign a search API item to one person and its adapter to the other. Set the Jira link so **the API blocks the adapter**. The app checks the default outward label `blocks` and the matching link from the other issue. If desired, assign the integrator an independent filters task and a keyboard shortcut task. Use distinct keys in the same project.
3. Check Browse Projects, issue security, site app policies and both users’ eligibility for [Forge user impersonation](https://developer.atlassian.com/platform/forge/security/#user-impersonation). The manifest requests only `read:jira-work` with delegated reads. Each request reads both issues as the viewer and independently as the other configured participant. Only the viewer's fields reach their screen. There is no app-account fallback.

## Build the package

Use a current Node 24 LTS release and npm. Run these commands from a complete checkout. The resolver and API share their Jira configuration and signing code in `libs/common/jira.ts`.

```sh
npm ci --prefix apps/web
npm ci --prefix apps/forge
npm test --prefix apps/forge
npm run build --prefix apps/forge
```

The build compiles the same web client in Forge mode into `apps/forge/dist`. It checks the TypeScript resolver and validates the manifest locally. Without an app ID or backend origin, the validator uses temporary example values for this check alone.

## Configure the two sides

An authorized maintainer needs a [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/) login and a dedicated [LIVE deployment](compose.md#connect-an-authorized-jira-site). Expose only the API's `POST /forge/commands` route over public HTTPS. Keep the database, broker and worker private. Allow the API to retrieve [Atlassian's public signing keys](https://developer.atlassian.com/platform/forge/remote/essentials/#verifying-remote-requests). The API checks the Forge token and a signature over the exact request bytes. Preserve the authorization and `X-Mesiteia-Signature` headers.

Keep paid features disabled unless separately configured and approved. When enabled, text and call requests use the same signed route. The browser sends call setup data through Forge and exchanges audio directly with OpenAI. A [Forge iframe can request microphone access](https://developer.atlassian.com/platform/forge/custom-ui/iframe/). Browser permissions and network policies can still prevent a call. If a call fails, check the notice in the app and continue with text.

| Setting | Where to set it |
| --- | --- |
| `FORGE_APP_ID` | CLI environment and API. Use the complete registered app ARI. |
| `FORGE_ENVIRONMENT_ID` | API. Use the full environment ARI for the deployment. |
| `MESITEIA_API_ORIGIN` | CLI environment. Public HTTPS origin of the API, with no path or trailing slash. |
| `FORGE_BRIDGE_SIGNING_KEY` | API secret store and encrypted Forge variable. Generate 32 random bytes once per environment and encode them as standard base64. |
| `MESITEIA_JIRA_BINDING` | API secret store and encrypted Forge variable. Enter the same single-line JSON object on both sides. |

Example binding with fictional IDs and keys

```json
{"cloudId":"site-id","maya":"api-owner-account-id","sam":"integrator-account-id","search":"DEV-1","adapter":"DEV-2","filters":"DEV-3","shortcut":"DEV-4"}
```

Replace `cloudId` with the Jira Cloud ID, and `maya` and `sam` with distinct Atlassian account IDs. Those labels identify roles internally. Omit `filters` and `shortcut` if the tasks do not exist. Participant or task changes select a separate workspace. Never put these values into client build variables or source control.

## Install after authorization

Run Forge commands in `apps/forge`. Reuse the existing registration. For a new app only, [register once](https://developer.atlassian.com/platform/forge/cli-reference/register/) in a disposable copy with the app ID line omitted. Keep the resulting app ARI and the repository's parameterized manifest. List environments with `forge environments list`. The environment ARI has the form `ari:cloud:ecosystem::environment/APP_UUID/ENVIRONMENT_UUID`.

Export both CLI settings and use [encrypted runtime variables](https://developer.atlassian.com/platform/forge/cli-reference/variables-set/) for the two private values. The following example uses the development environment and reads values from protected files supplied by the operator.

```sh
forge variables set -e development --encrypt --read-secret-value FORGE_BRIDGE_SIGNING_KEY < "$SIGNING_KEY_FILE"
forge variables set -e development --encrypt --read-secret-value MESITEIA_JIRA_BINDING < "$JIRA_BINDING_FILE"
npm run build
forge lint
forge deploy -e development
forge install -e development --product jira --site "$JIRA_SITE"
```

Use two eligible contributors during development. Redeploy after changing runtime variables. For external reviewers, repeat the environment configuration for production, verify the public backend and [enable sharing](https://developer.atlassian.com/platform/forge/distribute-your-apps/) for the unlicensed production app. Have an administrator install it on the configured site. The installation link alone does not configure other sites.

Before calling the integration verified, repeat the walkthrough on a clean installation, then remove one user's access to the adapter. Refresh both windows. Neither should display the protected result. Restore access, change the link direction, and check that the plan stays unavailable. Confirm that Jira history contains no app writes.
