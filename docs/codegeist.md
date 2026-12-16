# Mesiteia for Codegeist 2026

**Entry draft.** The installation link, clean-site test and public video are pending. The copy below describes the intended reviewer experience. Check it against the production build before submitting. Use [the Jira guide](jira.md) for installation and [the local demo](run.md) for rehearsal with fictional data.

## Devpost copy

### Elevator pitch

Mesiteia runs standup between personal assistants in Jira. Each developer gets a next step, while the team hears only the work details it needs.

### Category

**Apps for Software Teams.** Developers building connected services often have to decide whether to start against samples, wait for a dependency or pick up other work. Mesiteia makes that decision visible where the team tracks the dependency.

### What it does

Two Jira issues say *In Progress*. One developer owns a search API. Another is building the adapter that turns its responses into results on screen. The adapter developer needs an answer today. Will the response format and the way we fetch the next page stay the same?

On an assigned issue, open **••• → Open Mesiteia assistant**. When there’s one matching two-person handoff, the assistant opens on it. Start a call if the workspace provides voice, type a question or bring a file into the conversation. You can leave as soon as you’ve explained what matters.

Each person talks to a personal assistant. The assistant keeps private notes and can share specific work updates for a limited time. People can inspect the exact wording, correct it or withdraw it. At standup, the assistants compare those updates, flag missing information and suggest a next step for each person.

If the format and pagination cursor are stable and the adapter developer can use sample responses, testing can start with samples. Change just the cursor update and the plan shifts to independent work. The Jira statuses stay the same. Connecting the real service still needs verification.

### What Forge contributes

A [Forge global page](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-global-page/) opens Mesiteia in Jira through Custom UI. The [issue action](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-issue-action/) also brings that assistant directly to the task. The Forge resolver uses the signed-in account to find a blocking relationship and checks each assignee’s access to the chosen issues. [Forge Remote](https://developer.atlassian.com/platform/forge/remote/) carries a signed request to Mesiteia. The server verifies the Forge invocation and keeps each person's notebook separate. The worker builds the shared standup from permitted facts. When access checks fail, the app withholds the shared plan. Jira remains read-only.

On sites with Rovo, the **Mesiteia Handoffs** [agent](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-agent/) can answer “What is blocking APP-2?” Its Forge action verifies the direction of the link as the caller. It can point to the question that needs answering. Only the private assistant can use the person’s notes.

### Built with

Atlassian Forge, Jira Cloud, React, TypeScript, NestJS, PostgreSQL and Kafka. OpenAI supports optional free-form chat, voice and background processing. The review below uses rule-based chat and needs no model key from the reviewer.

## Reviewer walkthrough

Have a Jira site administrator install the app using the production link. Use two separate test accounts in the same Jira project. Both participants should agree to the test and be able to read both issues. Follow [the Jira setup instructions](jira.md) first. Use a fresh pair with no other shared updates. Keep both issues *In Progress* throughout.

1. Assign **Search API** to Alex and **Search adapter** to Dana. Set the link so **Search API blocks Search adapter**. Use the actual keys Jira gives you. Alex opens **Apps → Mesiteia**, finds the pair under **Choose a Jira handoff** and selects **Open assistant**. Dana opens **••• → Open Mesiteia assistant** on the adapter. Check both keys. If prompted, choose the same pair, leave **Backup task** empty and choose **Open assistant**.
2. As Alex, type “Remember the cursor needs a second look.” Open **My notes**, edit that note to “The response format is stable. The cursor is fixed. Draft seven was a mess.” Save the note. Choose **Preview & share**, check that only the format and cursor appear, select **1h** and share with Dana.
3. As Dana, check that Alex’s note is absent from **My notes**. Choose **New note**, enter “I can use sample responses for the adapter.” Save, preview and share with Alex for one hour. Open **Standup → Run standup**. Look for **Build the adapter with sample data**. Check the detailed report for the staging question and the absence of the sentence about draft seven.
4. As Alex, edit the same note, replacing “The cursor is fixed.” with “The cursor will change.” Save and share the revised preview for one hour. As Dana, rerun standup. Expect **Prepare adapter error tests**. Check that the plan keeps the service disconnected and that Jira still shows both original statuses.
5. As Alex, choose **Review sharing → Withdraw sharing**. As Dana, open **Jira work → Refresh**, then return to **Standup**. The previous plan should no longer be actionable.

Clear updates from chat and calls can be shared automatically for 48 hours. This example starts with an unresolved detail and uses the manual sharing controls on edited notes. [Review sharing and privacy](privacy.md) before adding data.

### Optional checks for a live recording

If the site has Rovo, ask **Mesiteia Handoffs** what blocks the adapter key. Verify the direction before including the reply. If voice is funded, test a separate call with a fictional prompt first. Show the microphone indicator, end the call and verify the private summary. Keep the controlled comparison below on a fresh pair. Cut any unverified capability from the recording and submission copy.

### If you have only one test account

Assign both issues to your own Jira account. Open the same pair in the API role for Alex’s steps and the adapter role for Dana’s steps. You are rehearsing both sides as yourself. This exercises the Jira dependency and plan change. Use two distinct sign-ins to test whether one person can see the other’s notes.

## YouTube recording script

**Target length 4 minutes 30 seconds.** Record the installed production app with fictional content, two authorized browser profiles and English narration. Keep the Jira keys legible. Use a screen label for each signed-in role. Hide installation links, personal details, credentials and unrelated work. The times include interaction and reading pauses.

| Time | Show | Say |
| --- | --- | --- |
| 0:00–0:25 | Jira issues side by side. Point to the two statuses and the blocking link. | “Both tasks are in progress. Dana can spend today building the adapter or lose tomorrow rewriting it. What she needs to know is whether the next page of search results will still work the same way.” |
| 0:25–0:55 | Open Mesiteia as Alex. Show Dana opening the same pair directly from the issue menu. | “Mesiteia gives each person an assistant. This page runs inside Jira with Forge. The resolver checks who signed in, which issues are linked and whether both people can see them. Forge Remote connects that work to their assistants.” |
| 0:55–1:45 | Follow step 2. Pause on the full private note, then the shorter preview and its expiry. | “Alex asked the assistant to remember a question about pagination. Now he knows the format and cursor are stable. His note also says what he thought of the seventh draft. Look at what leaves his notebook. Two facts, for one hour.” |
| 1:45–2:20 | Open Dana’s separate profile. Show her notebook and share the sample-data note. | “Dana has her own notebook. Alex’s opinion stays with Alex. Dana adds the detail he couldn’t supply. She can test with sample responses.” |
| 2:20–3:00 | Run standup, expand the report and show Dana’s plan. | “Their agents run the standup. They have enough evidence to try samples. They still need a staging check before connecting the service. Dana can start writing tests while Alex checks the real API.” |
| 3:00–3:55 | Change the cursor sentence as Alex. Show the old plan becoming unavailable, the new preview and Dana’s second standup. | “Now the cursor will change. Alex corrects one sentence. Editing withdraws the old update. After he shares the correction, Dana gets a different suggestion. She can prepare timeout and cancellation tests without relying on the shape of the response.” |
| 3:55–4:30 | Withdraw the update, refresh Dana’s plan and return to the original Jira issues. | “Alex can withdraw the update and the old recommendation stops being usable. The tasks are still assigned to the same people, with the same statuses. One work detail changed what Dana can do today. That is the handoff Mesiteia handles.” |

## Before submitting

[Official rules §§1–6](https://codegeist2026.devpost.com/rules), [event overview](https://codegeist2026.devpost.com/) and [organizer checklist](https://codegeist2026.devpost.com/updates/47935-one-week-left-your-codegeist-submission-checklist) reviewed December 16, 2026. Registration and submission close **December 22, 2026 at noon PST (20:00 UTC)**. Keep the judged version and services available through judging, January 5 to February 3, 2027.

| Item | What remains |
| --- | --- |
| Production installation link | **Pending.** Paste the external [Sharing link](https://developer.atlassian.com/platform/forge/distribute-your-apps/#start-sharing-your-app) after a second site's administrator completes the walkthrough. Include setup and test instructions in the entry. |
| Developer Console App ID | **Pending.** Copy the ID of the app behind that link. |
| Public YouTube link | **Pending.** Upload only authorized footage. Verify signed-out playback, English narration, readable actions and a duration under five minutes. |
| Project history | **Entrant to confirm.** Provide the actual start date, prior publication status and any earlier work. The repository history begins December 16, 2026. It includes the Forge manifest, Jira module and resolver. The reviewer build adds selection of linked issues inside Jira and a plan for independent work even when there are only two issues. |
| Entrant and form | **Pending.** Confirm Devpost registration, Atlassian developer access, eligibility, rights, funding restrictions, team invitations and representative if applicable. Complete the authenticated form, including the Forge feedback, AI tools and survey questions. Disclose Codex assistance with implementation, tests and documentation, plus any other tools used. Verify the submitted status and save the receipt. |

**Optional Best Agents track.** The app includes a native `rovo:agent` module with a read-only action. The [rules](https://codegeist2026.devpost.com/rules) list this module under Best Agents. Verify activation, the actual response and restricted-issue handling on the installed app before claiming the bonus. The main Software Teams walkthrough requires neither a Rovo conversation nor OpenAI credits. No claim is made for Atlassian MCP, Teamwork Graph or Marketplace. Keep the reviewer app unlicensed and separate from any Marketplace submission so link distribution remains available.

[Back to Mesiteia](../README.md)
