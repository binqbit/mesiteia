# Connect Mesiteia to Jira

The [local demo](../README.md) works without Atlassian accounts. This optional installation uses real Jira Cloud work items and the hosted Mesiteia API. An organizer connects one Jira site, the two people responsible for the linked work and any additional teammates who agree to participate. The app reads Jira. It never posts comments, reassigns issues or changes a status.

## Try an installed app

Open **Apps → Mesiteia** in Jira. Everyone on the configured team should see the same linked work. Each person keeps separate notes, private summaries and an individual plan. Only the integrator sees the optional alternative tasks. Mesiteia drops an alternative when it reaches Jira’s Done category, even if the workflow calls that status “Shipped”. Enter a short update, review which facts can leave the notebook and start a standup. Change the cursor answer without changing Jira and compare the proposed next steps. Team results stay in Mesiteia.

Try **Standup → Agent messages** to ask one colleague’s assistant about a blocker. Only the two people in that exchange can see the question and its current answer. When the answer needs more information, the recipient can review their notes. A withdrawn update disappears from future answers. Sending “I accepted the task” tells the other assistant about your decision and leaves the Jira issue untouched.

If the dependency disappears, check that everyone on the roster can open both work items and that the assignment and link still match. Private withdrawal and deletion remain available when a Jira read fails. A setup or identity error blocks the connection. There is no automatic switch to fictional data.

## Prepare a review site

1. Choose a test project. Ask everyone to approve the use of their Jira account for this scenario, including fresh access checks while a teammate is using the app. Use fictional task content. Jira issue summaries, status, keys and visible display names are sent to the configured backend. The personal assistant also sends the user's own input there.
2. Assign a search API item to one person and its adapter to the other. Set the Jira link so **the API blocks the adapter**. The app checks the default outward label `blocks` and the matching link from the other issue. If desired, assign the integrator an independent filters task and a keyboard shortcut task. Use distinct keys in the same project.
3. Check Browse Projects, issue security, site app policies and each participant’s eligibility for [Forge user impersonation](https://developer.atlassian.com/platform/forge/security/#user-impersonation). The manifest requests only `read:jira-work` with delegated reads. Each board check reads both issues as the viewer and independently as every other configured participant. Only the viewer’s issue fields reach their screen. A missing or inconsistent view hides shared work for everyone. The number of Jira reads increases with the team size. Playback controls do not fetch issues. There is no app-account fallback.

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
{"cloudId":"site-id","maya":"api-owner-account-id","sam":"integrator-account-id","search":"DEV-1","adapter":"DEV-2","filters":"DEV-3","shortcut":"DEV-4","members":[{"accountId":"third-account-id","name":"Jo Rivera"}]}
```

Replace `cloudId` with the Jira Cloud ID, and `maya` and `sam` with distinct Atlassian account IDs. Those labels identify roles internally. Omit `filters` and `shortcut` if the tasks do not exist. Never put these values into client build variables or source control.

For the original two-person workspace, omit `members` or use an empty list. To include more people, add one entry per additional teammate. Use a distinct account ID and a recognizable display name for each. Mesiteia uses these configured names for the extra participants. If a first name matches several people, the assistant needs a unique full name before it can send a question.

**Keep the order stable.** Adding, removing, replacing or reordering accounts selects a separate workspace. Changing the site or any linked issue key does the same. This keeps the previous team’s private context out of the new group. Correcting a display name alone preserves that account’s workspace. Update the configuration on both sides together.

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

Use eligible contributors during development. Redeploy after changing runtime variables. For external reviewers, repeat the environment configuration for production, verify the public backend and [enable sharing](https://developer.atlassian.com/platform/forge/distribute-your-apps/) for the unlicensed production app. Have an administrator install it on the configured site. The installation link alone does not configure other sites.

Before calling the integration verified, repeat the walkthrough on a clean installation, then remove one participant’s access to the adapter. Refresh each person’s view. The protected result and agent exchanges should disappear for everyone. Restore access, change the link direction, and check that the plan stays unavailable. Confirm that Jira history contains no app writes.
