# Mesiteia for Codegeist 2026

**Entry draft, December 17, 2026.** The production link, external Jira Cloud installation, Rovo conversation, installed voice call and public video are pending. Verify every claim against the installed build before submission. Use the [Jira guide](jira.md) for setup, [verification status](forge-readiness.md) for the evidence so far and the [local demo](run.md) for a rehearsal with fictional tasks.

## Devpost copy

### Elevator pitch

Two Jira tasks still say In Progress. Mesiteia compares updates from personal assistants to tell a developer when to start with mocks and when to switch tasks.

### Category

**Apps for Software Teams.** Developers working on linked tasks often have to decide whether to start today, wait for a dependency or pick up other work. Mesiteia brings the facts behind that decision into Jira.

### What it does

Alex owns a search API. Dana is building the adapter that turns its responses into results on screen. Both issues say *In Progress*. Dana needs to know whether the response format and the way to fetch the next page will stay the same. Alex needs to know whether Dana can work with sample responses.

Each developer opens **••• → Open Mesiteia assistant** on their Jira issue and talks to their own assistant by chat or, where available, voice. A clear update can produce a short work fact automatically. The developer can see the wording and expiry, correct it or withdraw it.

Before standup, each assistant prepares talking points from the facts available to this project. The agents work from that prepared agenda, with private notes and conversations kept out of the discussion. They identify missing evidence, compare updates and give each person a plan with a reason.

When both sides confirm what they need, Dana can start testing with samples. If Alex says the pagination cursor will change, Dana can prepare timeout and cancellation tests instead. Connecting the real service still needs verification. Withdrawing a fact makes the affected plan unusable. The issues keep their original statuses and assignees.

### What Forge contributes

A [Forge global page](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-global-page/) and [issue action](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-issue-action/) open the same Custom UI inside Jira. The resolver uses the signed-in account to find the blocking link and checks both assignees’ access to both issues. [Forge Remote](https://developer.atlassian.com/platform/forge/remote/) carries a signed request to Mesiteia. The server verifies the invocation and the worker runs the standup. If Jira can no longer confirm access, Mesiteia withholds the shared plan. Jira remains read-only.

### Optional Best Agents description

**Mesiteia Handoffs** is a [native Rovo agent](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-agent/) that helps someone choose a dependency to check first. Its read-only Forge action verifies visible Jira links as the caller. A task that both waits on another task and blocks work downstream comes first. The agent suggests a question to ask, then directs the developer to the private assistant on the assigned issue. The action has no access to personal notes. The recommendation leaves Jira priorities unchanged.

### Built with

Atlassian Forge, Jira Cloud, React, TypeScript, NestJS, PostgreSQL and Kafka. OpenAI supports optional free-form chat, voice and background processing. The core comparison works with rule-based chat. Reviewers supply no model key.

## Reviewer walkthrough

Have a Jira administrator install the app through the production link. Follow [the Jira setup instructions](jira.md#for-judges) and use fictional content. Start with a fresh pair in one project. Keep **Search API** and **Search adapter** *In Progress* throughout. The link must read **Search API blocks Search adapter**. Use the keys Jira assigns. Leave **Backup task** empty for this comparison.

- **One account.** Assign both issues to yourself. In **Apps → Mesiteia**, choose **Solo rehearsal** for the API key and select **Open assistant**. For Dana’s turns, use **Change Jira work** and open the assistant for the adapter key. Switch back the same way for Alex. If the shortcut is unavailable, choose the other role from the handoff list. This lets you rehearse both sides as yourself.
- **Two accounts.** Assign the API to Alex and the adapter to Dana. Use two consenting test participants in separate browser profiles. Both need access to the app and both issues. Each person opens **••• → Open Mesiteia assistant** on their assigned task. If asked, select the same pair and choose **Open assistant**. Use this path to check notebook isolation.

### Change one fact and compare the plans

The wording below is reproducible with **Rule-based chat**. If chat uses OpenAI, check the actual **Shared automatically** notice after each update. A model can omit a fact. If a needed fact is missing, open **My notes → New note**, enter the work fact, choose **Save note → Preview & share** and check the wording before sharing it for one hour. Record any manual intervention. For a later correction, edit that note directly to avoid conflicting reports. Each **Run standup** starts a meeting on demand so you can compare results without waiting for the daily schedule.

1. **Alex** sends “Remember the response format is stable. The cursor is fixed. Draft seven was a mess.” Check the sharing notice. Only the stable format and cursor should appear. Open **My notes** to compare the saved note with **What teammates see**.
2. **Dana** opens **Standup → Run standup**. Expect **Hold the adapter** because Dana has yet to confirm that samples will work. Expand **Team updates** and **Detailed report**. Neither should include Alex’s aside about draft seven. With separate accounts, check that Alex’s private note is absent from Dana’s notebook.
3. **Dana** returns to **Assistant** and sends “I can use sample responses for the adapter.” Run standup again. Expect **Build the adapter with sample data**. Read the reason beside the plan. The staging check is still open and the service should stay disconnected.
4. **Alex** sends “The cursor will change.” Check that the new shared wording mentions the changing cursor. This replaces the earlier automatic cursor update while the format stays stable.
5. **Dana** runs standup again. Expect **Prepare adapter error tests** and a reason about the cursor change. Compare the two Jira tasks. Neither status nor assignment should have changed. With a separate independent backup selected, the expected plan is **Switch to independent work** instead.

### Inspect, correct or withdraw an update

Clear chat and call updates can be available to the project for up to 48 hours. Review [sharing and privacy](privacy.md) before entering any data.

- **Withdraw.** After step 5, Alex opens **My notes → Shared details** and finds the changing cursor update. Choose **Review sharing → Withdraw sharing**. As Dana, open **Jira work → Refresh**, then **Standup**. The old plan should require a fresh check and offer no **Accept plan** button. Withdrawal prevents future use. People may remember what they saw earlier.
- **Correct a note.** In Alex’s notebook, edit the latest cursor note to “The cursor is fixed.” Choose **Save note**. Edits cancel the prior sharing for that note. Select **Preview & share**, inspect the wording, choose **1h** and share. With the earlier format and sample facts still active, Dana’s next standup should return to sample testing.
- **Check a privacy request.** On a fresh pair, Alex sends “I am blocked. Don’t pass this on.” Dana runs standup. Check that Alex’s update in **Team updates** contains no blocker. The text of the private conversation should also stay out of the detailed report.
- **Check a different dependency.** On a fresh pair, link **Prepare migration** to **Release dashboard** with **blocks**. The first owner sends “My task is complete.” The second sends “I am blocked.” With no backup selected, the second owner should see **Identify what is still missing** after running standup. The plan should name the current keys and ask what is missing from the handoff. No pagination or adapter advice should appear.

### Optional checks for a live recording

**Rovo.** As Dana, select **Mesiteia Handoffs** in Rovo. Ask “What is blocking APP-2?” using the real adapter key. Check the direction of the link and the suggested question. Ask “Which of my handoffs should I check?” to see how it recommends a starting point among verified assignments. Confirm a hidden issue stays hidden. Keep the prompt limited to Jira keys. [Try the Rovo agent](jira.md#try-the-rovo-agent).

**Voice.** If the workspace funds voice, test [a short installed call](jira.md#go-straight-to-a-call) on a separate pair. Verify the microphone state, an audible response, hangup and a private summary. Check that declining the microphone still leaves chat available. Only show capabilities verified on the installed build.

## YouTube recording script

**Target length 4 minutes 15 seconds.** Record the installed production version using fictional data, two authorized browser profiles and English narration. Label each role, keep keys readable and hide installation URLs, unrelated work and credentials. Use clips of the actual outcomes for the opening comparison. If claiming Best Agents, include a verified Rovo exchange. Otherwise omit that segment and the bonus description.

| Time | Show | Say |
| --- | --- | --- |
| 0:00–0:20 | Put Dana’s two recorded plans side by side. Show the same issue keys and *In Progress* statuses. Highlight the cursor change. | “Should Dana build with samples or switch to error tests? Both Jira tasks are still in progress. One detail about the next page of results changes what Dana can do today.” |
| 0:20–0:55 | Show the blocking link. If verified, ask Rovo what blocks Dana’s issue. Open the private assistant from the issue menu. | “Dana’s adapter depends on Alex’s API. Forge checks who signed in and whether both people can see the linked tasks. The link tells us where to look. The developers know what is ready.” |
| 0:55–1:45 | Show Alex’s update, the private aside and the exact facts shared. Use installed voice only if verified. Switch to Dana, trigger the first standup and show the missing confirmation. | “Alex knows the format and cursor are stable. His assistant shares those two facts. His opinion about the last draft stays in his notebook. We’ll run standup now. Dana still needs to say whether sample data is enough.” |
| 1:45–2:35 | Send Dana’s update. Rerun standup, point to the plan and expand the staging question. | “Dana can use samples. The agents compared the facts prepared for this meeting. Dana can start testing today, while Alex checks the real service on staging.” |
| 2:35–3:20 | As Alex, change just the cursor fact. As Dana, run standup and show the new reason and plan. | “The cursor will change. Tests that assume a fixed response could need a rewrite. Dana can still prepare timeout and cancellation tests.” |
| 3:20–4:15 | Withdraw Alex’s update, refresh Dana’s workspace and show that the prior plan cannot be accepted. Return to the two Jira issues. | “Alex can withdraw that update. Dana now needs a fresh check before relying on the plan. Both people still own the same tasks. They know what to verify next without putting the private conversation into Jira.” |

## Before submitting

[Official rules §§1–6 and 8](https://codegeist2026.devpost.com/rules), [event overview](https://codegeist2026.devpost.com/) and [organizer checklist](https://codegeist2026.devpost.com/updates/47935-one-week-left-your-codegeist-submission-checklist) reviewed December 17, 2026. Registration and submission close **December 22, 2026 at noon PST (20:00 UTC)**. Keep the judged version and services available through judging, January 5 to February 3, 2027.

| Item | What remains |
| --- | --- |
| Production installation link | **Pending.** Paste the external [Sharing link](https://developer.atlassian.com/platform/forge/distribute-your-apps/#start-sharing-your-app) after a second site's administrator completes the walkthrough. Include setup and test instructions in the entry. |
| Developer Console App ID | **Pending.** Copy the ID of the app behind that link. |
| Public YouTube link | **Pending.** Upload only authorized footage. Verify signed-out playback, English narration, readable actions and a duration under five minutes. |
| Project history | **Entrant to confirm.** Provide the actual start date, prior publication status and any earlier work. The repository history begins December 16, 2026. It includes the Forge manifest, Jira module and resolver. The reviewer build adds selection of linked issues inside Jira and a plan for independent work even when there are only two issues. |
| Entrant and form | **Pending.** Confirm Devpost registration, Atlassian developer access, eligibility, rights, funding restrictions, team invitations and representative if applicable. Complete the authenticated form, including the Forge feedback, AI tools and survey questions. Disclose Codex assistance with implementation, tests and documentation, plus any other tools used. Verify the submitted status and save the receipt. |

**Optional Best Agents track.** The app includes a native `rovo:agent` module with a read-only action. The [rules](https://codegeist2026.devpost.com/rules) list this module under Best Agents. Verify activation, the actual response and restricted-issue handling on the installed app before claiming the bonus. Include the agent in both the write-up and the video if selected. The main Software Teams walkthrough can run on rule-based chat without Rovo or OpenAI credits. No claim is made for Atlassian MCP, Teamwork Graph or Marketplace. Keep the reviewer app unlicensed and separate from any Marketplace submission so link distribution remains available.

[Back to Mesiteia](../README.md)
