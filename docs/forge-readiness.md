# Jira review readiness

**December 22, 2026** · Forge Development version 4 is installed on one Jira Cloud test site. A production installation by an external administrator remains pending. The [installation guide](jira.md) describes the release and the [entry draft](codegeist.md) gives the walkthrough and recording script.

## What the integration reused

The baseline at `3075b2b` already contained [a Jira global page](../apps/forge/manifest.yml), the React application, an authenticated Forge Remote command route and a fixed site configuration. A fresh reviewer could not choose work from their own Jira site. The original demo ran in a clean checkout with `npm run demo:offline`. A guest could save a chat note, withhold a private reason and change a plan with the simulated board unchanged. That trial did not involve Atlassian.

| Area | Starting point | Work needed for an installation link |
| --- | --- | --- |
| UI and identity | React, an Atlassian entry point and separate guest sessions | Read the viewer's own open tasks, show links, choose a handoff and clear stale screens on a refusal. |
| Jira and the API | A fixed roster, issue keys, delegated reads, signed requests, token verification and replay checks | Derive a pair from live reads and scope each request to its installation, site, assignments and issue identities. Retain the fixed setup for existing teams. |
| Notes and standup | Private memory, editable notes, grants, withdrawal, a queue, team discussion and personal plans | Use the same workflow with an empty Jira notebook. Require affirmative evidence for mocks. Plan independent work with only two issues. |
| Voice | Optional metered WebRTC, a server-side control channel and private summaries | Handle blocked embedding with one authorized call in another tab. Keep denial, service outages and expired links recoverable. |
| Distribution | A local UI build and example manifest validation | Reject unsuitable production settings, document the release, run a second-site trial and collect the evidence below. |

## What changed in this release

At `2af8dbb` the global page already supported discovering a handoff, issuing a one-call tab and comparing two plans. The release adds an [issue action](../apps/forge/manifest.yml), a [Rovo handoff check](../apps/forge/src/rovo.ts), direct [desktop entry](desktop.md) and a [two-profile rehearsal](../scripts/test-handoff.ts). It also checks the production configuration before serving requests, preserves Jira consent challenges, handles privacy requests and spoken corrections, and requires affirmative evidence for mock testing.

## Dependencies and current evidence

1. **Discover and bind the work.** The [picker](../apps/forge/src/picker.ts) depends on the signed-in user's [Jira issue search](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-search/) and the directed blocking link. [Resolver tests](../apps/forge/test/handler.test.ts) use the installed Forge libraries and simulated platform hooks. They exercise delegated reads and the actual Remote request construction.
2. **Open a private workspace.** The [backend integration test](../apps/backend/installed.test.ts) uses locally signed test tokens, simulated Jira issues, the LIVE-mode Nest route, an embedded database and the standup job runner. It checks changed assignees, another site, another installation, a denied issue, repeated requests, note correction, withdrawal and both planning outcomes. The API receives no real Atlassian token in this test.
3. **Exercise the reviewer journey.** Run `npm run test:handoff` after the [Forge build](jira.md#build-and-check-the-source). In two Chrome profiles, Alex used the global picker and Dana opened the adapter from its issue action. Both plans, the staging question, private wording, unchanged statuses and withdrawal passed. The test uses the compiled UI, actual resolver, signed command, local Nest LIVE route, database and queue. Jira, its container and invocation issuer are simulated. The [browser suite](../apps/web/jira-tests/entry.spec.ts) also covers a cross-origin iframe with microphone access allowed and blocked, service loss and stale work.
4. **Build and rehearse.** The [release checks](../.github/workflows/release-checks.yml) are defined in the repository. The results below come from local runs. The development deploy passed authenticated Forge lint and manifest validation. Hosted GitHub Actions remain unverified.
5. **Release and observe.** A registered app, an authorized Forge account, a reachable HTTPS deployment, matching secrets and a second Jira Cloud test site are required to [deploy and enable Sharing](jira.md#deploy-and-share-the-link). Run the [clean-site smoke test](jira.md#clean-site-smoke-test) before claiming installation, effective scopes, real account isolation or live audio. Keep the app release, observed results, external link and any remaining issues together. A video and a Devpost submission are separate steps.

## December 22 development checks

- Forge reported a successful development deployment and an up-to-date Jira installation. The only Jira permission remains `read:jira-work`. The temporary HTTPS service answered the browser and rejected an invalid call link.
- The personal entry opened on an empty simulated board. A second account and the original account’s linked handoff had separate notebooks. The compiled UI, resolver and LIVE backend ran together with a simulated Jira host and invocation issuer.
- The [voice check](voice.md#what-has-been-checked) used real OpenAI audio in a local HTTPS tab. A signed-in call from the installed Jira page and a clean installation from a production sharing link are still unverified.

## What passed locally on December 17

The [current walkthrough](codegeist.md#reviewer-walkthrough) begins with a private conversation in an empty Jira notebook. With the same two issue statuses, Dana first waits, then starts with samples, then changes course after Alex corrects one fact. A second pair tests a completed migration with a blocked dashboard. The plan asks what is missing. None of these recommendations updates Jira.

| Check | Local result | Boundary |
| --- | --- | --- |
| Application | 170 tests passed at `b6f79b2`. The suite includes [privacy controls](../apps/backend/disclosure.test.ts), the [prepared agenda and upgrade](../libs/assistant/project-facts.test.ts), delayed responses, correction order, owner isolation and [cross-project memory](../apps/backend/personal.test.ts). | Test tokens and local data. No authenticated site or paid model traffic in this run. |
| Forge package | 42 Forge tests and 22 Jira browser cases passed. The production build accepted synthetic settings. CLI packages checked the manifest, shared resources, separate Node bundles and client-side lint. | The platform and token issuer were simulated. Authenticated lint, deployment, Sharing and live Rovo behavior remain open. |
| Two participants | Three [browser rehearsals](../scripts/test-handoff.ts) passed through the signed API route. They cover manual approval, automatic updates with withdrawal and the non-API handoff. Nine additional privacy and phrasing checks passed in local browser profiles. | No real Jira issues, signed-in Jira profiles or installed iframe. |
| Local operation | Two independent guest launches changed plans after a correction. The Compose TEST stack built and passed its service and workflow checks. A clean native PostgreSQL and Kafka run at `b6f79b2` passed all 66 browser cases after a duplicate call-ending indicator was fixed. | Fictional work, local services and simulated media. The Compose check preceded the final privacy changes. |
| Desktop | A local Linux x64 package opened directly in the assistant. The chat displayed just the weekday in its sharing notice. The owner withdrew it and reopened the app to find the note private and chat empty. | Unsigned local package. Synthetic microphone permission, no human listening test. |

To reproduce the current checks, follow the [local commands](run.md), [Compose guide](compose.md), [desktop instructions](desktop.md) and [Forge build steps](jira.md#build-and-check-the-source). Before updating an existing installation, read [which updates are withdrawn](run.md#upgrading-an-existing-notebook). Earlier voice evidence below is specific to its original build.

## What passed locally on December 16

| Area | Observation | Limit |
| --- | --- | --- |
| Application | 146 server and library tests, 39 Forge tests including five Rovo cases, 20 Jira UI tests and one two-profile rehearsal passed. Locked production dependency audits reported zero known vulnerabilities across four packages. | No real users, Jira grants, site data or Rovo model responses. Dependency audits cannot certify security. |
| Forge package | The production build used synthetic identifiers. CLI 16.2.0 compiled both handlers and 16 local static linters reported no findings. The Custom UI uses the same resource in both modules. | No authenticated deployment, app registration check or Sharing URL. |
| Local demo | Two clean source checkouts completed the guest walkthrough. The Compose demo also completed it from a checkout with restrictive file permissions. | The board and people are fictional. |
| Distributed services | PostgreSQL and Kafka ran under rootless Docker. The TEST stack passed service checks and 64 browser tests. A separate LIVE configuration passed health, rejected guest access and unsigned commands, and served no demo homepage. | LIVE used local synthetic settings. Public HTTPS routing, uptime and the production secret store remain untested. |
| Interface | Both themes were checked at six viewport sizes from 320 × 568 to 1440 × 900. Automated accessibility checks reported no violations in 47 selected states. | Desktop Chrome emulation and sampled checks. Physical mobile devices and assistive technology still need review. |
| Desktop | The Electron smoke test checked sandboxing, camera denial, synthetic audio permission, notebook separation and restart. An unsigned Linux x64 package opened after extraction and retained a private note across restarts. | The desktop app uses its own demo data. Only Linux was tested. |
| Voice | A real OpenAI Realtime call in the development Electron app used generated speech. Outbound and inbound audio had measurable energy. The media player started and a private recap was saved. A separate HTTPS tab rehearsal used local Chromium peers. | No physical microphone or loudspeaker, installed Jira call, live language switch or human listening test. See [voice evidence](voice.md#what-has-been-checked). |

## What changes a plan

For the English review example, the API owner must share evidence for **both** the response format and the pagination cursor. The adapter owner must also confirm they can use sample responses. A prediction, a negative statement or a matching Jira status cannot establish readiness. Local rules recognize a limited set of phrases. Use the [exact example](codegeist.md#reviewer-walkthrough) to reproduce the contrast.

If the cursor will change, Dana can start an eligible backup task or draft timeout and cancellation tests. A backup belongs to Dana's view. Its eligibility depends on the links Jira makes visible to her. Check for other dependencies before acting. When evidence conflicts, the assistants ask for clarification. The live Jira route has no staging verification source. Neither accepting a recommendation nor running standup changes Jira or connects an API.

[Back to Mesiteia](../README.md)
