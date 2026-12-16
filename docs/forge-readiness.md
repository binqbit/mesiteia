# Jira review readiness

**December 16, 2026** · Mesiteia has a locally validated Forge package. An external Jira administrator has yet to install it. The [installation guide](jira.md) describes the release and the [entry draft](codegeist.md) gives the walkthrough and recording script.

## What the integration reused

The baseline at `3075b2b` already contained [a Jira global page](../apps/forge/manifest.yml), the React application, an authenticated Forge Remote command route and a fixed site configuration. A fresh reviewer could not choose work from their own Jira site. The original demo ran in a clean checkout with `npm run demo:offline`. A guest could save a chat note, withhold a private reason and change a plan with the simulated board unchanged. That trial did not involve Atlassian.

| Area | Starting point | Work needed for an installation link |
| --- | --- | --- |
| UI and identity | React, an Atlassian entry point and separate guest sessions | Read the viewer's own open tasks, show links, choose a handoff and clear stale screens on a refusal. |
| Jira and the API | A fixed roster, issue keys, delegated reads, signed requests, token verification and replay checks | Derive a pair from live reads and scope each request to its installation, site, assignments and issue identities. Retain the fixed setup for existing teams. |
| Notes and standup | Private memory, editable notes, grants, withdrawal, a queue, team discussion and personal plans | Use the same workflow with an empty Jira notebook. Require affirmative evidence for mocks. Plan independent work with only two issues. |
| Voice | Optional metered WebRTC, a server-side control channel and private summaries | Handle blocked embedding with one authorized call in another tab. Keep denial, service outages and expired links recoverable. |
| Distribution | A local UI build and example manifest validation | Reject unsuitable production settings, document the release, run a second-site trial and collect the evidence below. |

## Dependencies and current evidence

1. **Discover and bind the work.** The [picker](../apps/forge/src/picker.ts) depends on the signed-in user's [Jira issue search](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-search/) and the directed blocking link. [Resolver tests](../apps/forge/test/handler.test.ts) use the installed Forge libraries and simulated platform hooks. They exercise delegated reads and the actual Remote request construction.
2. **Open a private workspace.** The [backend integration test](../apps/backend/installed.test.ts) uses locally signed test tokens, simulated Jira issues, the LIVE-mode Nest route, an embedded database and the standup job runner. It checks changed assignees, another site, another installation, a denied issue, repeated requests, note correction, withdrawal and both planning outcomes. The API receives no real Atlassian token in this test.
3. **Exercise both interfaces.** The [Jira browser suite](../apps/web/jira-tests/entry.spec.ts) loads the compiled Custom UI with an imitation host. It checks desktop and mobile layouts, solo roles, failures, stale results, microphone denial and the separate voice tab. Two browser profiles also completed the [reviewer walkthrough](codegeist.md#reviewer-walkthrough) twice through the registered Forge handler, loopback API and real standup runner. The host, Jira responses and invocation tokens were simulated. A separate loopback test exchanged synthetic media between local Chromium peers through call setup on an HTTPS test origin. No human microphone, Jira iframe or live provider participated.
4. **Build and rehearse.** The server suite passed 137 tests. The Forge package passed 25 tests and the simulated Jira UI passed 14 browser tests. Two fresh DEMO checkouts completed the guest walkthrough. A separate TEST deployment with local PostgreSQL and Kafka passed the service checks and 59 browser tests. Compose configuration was validated. The Docker engine was unavailable. The isolated CLI compiler built the resolver and the production build passed using synthetic settings. All 16 local CLI linters, including the permissions check, reported no findings using test settings. The full authenticated Forge lint and server checks are pending.
5. **Release and observe.** A registered app, an authorized Forge account, a reachable HTTPS deployment, matching secrets and a second Jira Cloud test site are required to [deploy and enable Sharing](jira.md#deploy-and-share-the-link). Run the [clean-site smoke test](jira.md#clean-site-smoke-test) before claiming installation, effective scopes, real account isolation or live audio. Keep the app release, observed results, external link and any remaining issues together. A video and a Devpost submission are separate steps.

## What changes a plan

For the English review example, the API owner must share evidence for **both** the response format and the pagination cursor. The adapter owner must also confirm they can use sample responses. A prediction, a negative statement or a matching Jira status cannot establish readiness. Local rules recognize a limited set of phrases. Use the [exact example](codegeist.md#reviewer-walkthrough) to reproduce the contrast.

If the cursor will change, Dana can start an eligible backup task or draft timeout and cancellation tests. A backup belongs to Dana's view. Its eligibility depends on the links Jira makes visible to her. Check for other dependencies before acting. When evidence conflicts, the assistants ask for clarification. The live Jira route has no staging verification source. Neither accepting a recommendation nor running standup changes Jira or connects an API.

[Back to Mesiteia](../README.md)
