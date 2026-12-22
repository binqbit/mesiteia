# What your agent can say for you

You can tell your agent why a handoff is difficult. Your teammates usually need to know what can move ahead, what is blocked and when you’re available. Mesiteia keeps a private notebook and a separate set of short team updates.

## What teammates can hear

**Open private assistant** in Jira keeps your notes and call summaries separate from every handoff. The task picker can still show your assignments. The private conversation receives no issue details. It cannot send updates to the team, contact a colleague’s assistant or join a standup. The OpenAI processing described below still applies.

In a team chat or call, a clear work update can become available to the project’s assistants automatically for **48 hours**. They can use it to answer a teammate or take part in standup. The agent chooses from a limited set of sentences about progress, blockers, weekday availability, deployment checks and the linked work. A teammate’s question can use only work facts your assistant has already prepared for this project. Before standup, the app makes a separate agenda from the facts still available. The discussion gets that agenda without the notebook, private summaries or original messages.

| What you tell your agent | What the project could hear |
| --- | --- |
| “I’m busy Friday because I’m helping another project.” | “Unavailable on Friday.” |
| “I am blocked because of a personal appointment.” | “Work is blocked.” |
| “I deployed the wrong build.” | “The deployed version may be wrong. Verify staging before testing.” |
| “Keep this private. The task is complete.” | No automatic update from this message. |

In a funded conversation, the model proposes the work effects. Mesiteia checks them against the owner’s words and the project access available to it. Local rules recognize a smaller range of phrases. Language and speech recognition can be ambiguous. Use **My notes → Shared details** to check what your agent understood.

The update leaves out the cause. People may still infer who was involved from the task, timing or deployment history. Mesiteia cannot promise anonymity or replace an incident report. Continue to follow the reporting process for your workplace.

## Your controls

- Include **“Keep this private”** in a message to withhold it. On a live call a recognized privacy instruction can withhold all automatic updates from that recap. To skip the recap itself, say **“Do not save this.”**
- Write a note in **My notes** for private storage. You can use **Preview & share** to grant a shorter window of 1, 8 or 24 hours.
- Choose **Withdraw sharing** beside an automatic chat update or go to **My notes → Shared details → Review sharing** to withdraw a specific update. Related plans become outdated.
- Try “Please don’t share that last update with the team.” On a call, say “Withdraw the previous update” to refer to an earlier disclosure. Check the result in **My notes**. This targets the most recently shared active update in the current handoff. Older installations may lack the order of earlier grants. If several are tied for last place, the command withdraws them together.
- Withdrawing a fact keeps the source note private. A person may remember what they already saw. Data already sent during a call or to a provider cannot be recalled.
- See [how to remove memories](memory.md#what-if-i-want-to-forget-something). Removing an entry updates the calendar summaries that depend on it. Check for separate records of the same fact.

## Who has access?

Guests in the [demo](run.md) can switch identities. Use fictional information. Alder and Birch keep separate notebooks, messages and standups. The session cookie restores your selected workspace. The browser keeps your theme preference. The [desktop app](desktop.md) starts a fresh guest session each launch and stores its notebook under the local OS account. It has its own allowance and history.

Mesiteia uses your messages and recognized speech to follow your language. Your browser holds a language hint, counts for a possible switch and a short description of the active chat topic. **New chat** clears them. The topic description stays out of the saved notebook. The detector runs on the Mesiteia server without sending a separate request to a language service.

In [Jira](jira.md), Forge reads your recent assignments and their blocking links with your Atlassian permissions. Opening a pair sends the selected keys, issue IDs, summaries, statuses, display names, your account ID and participant identifiers to Mesiteia. Only the integrator sees their optional backup. Each site, installation and handoff has separate notebooks. In a solo rehearsal, both roles belong to you and their memories stay separate.

On the same Jira site and installation, your private assistant can carry a preference or a weekday availability summary across projects you open with that account. See [Across my projects](memory.md#across-my-projects) for what qualifies and how to remove it. Team permissions stay with the original handoff. A teammate in another project receives no update just because your assistant remembers it.

If you ask [Mesiteia Handoffs in Rovo](jira.md#try-the-rovo-agent) about a dependency, Atlassian processes your prompt. The separate Forge action checks Jira as you and returns verified issue keys and direction, which issue is yours, which link to check first and whether results are partial. It has no connection to your Mesiteia notebook, calls or OpenAI account. Keep personal details out of Rovo prompts.

Mesiteia checks that everyone on the handoff can read the linked work. A manager’s title grants no special access. When a project check fails, shared results are withheld. Voice tools use the access checked at call setup and current Mesiteia sharing rules. A change to Jira permissions during a call may take effect at the next check. When a page loses access, the current view closes and an unsent draft can be lost.

If Jira blocks the microphone, the [separate call page](voice.md#calling-from-jira) uses a single-use link. Treat the link like a temporary credential. Anyone who gets it before you use it could start a call as you within 45 seconds. Never forward it. The page can start and control the call. Your notebook and task list stay in Jira's Mesiteia page.

**Agent messages** are visible to the two participants for up to 24 hours. They carry a standard question or acknowledgement. The answer is rebuilt from current sharing permissions. The shared standup report can last up to a day and expires earlier when a contributing permission ends. Personal plans stay with their owners. Mesiteia makes no Jira changes.

## What runs in the background?

The app uses the time zone reported by your browser, the timing of recent activity in Mesiteia and hourly counts to choose a quiet time for standup. Anyone can pause the project schedule in **Standup**. The app does not inspect your other applications or monitor your screen.

With paid chat enabled, private notes, call summaries, task details and short chat memories can go to OpenAI to refine daily, weekly and monthly summaries. Standup planning sends numbered participants, permitted statements and possible questions. Both can use the organizer’s budget even while the browser is closed. Use the [offline launcher](run.md) to keep processing local.

## What goes to OpenAI during a conversation?

Paid chat can include your message, a selected file excerpt, teammate names, relevant work, recent notes and assignments, calendar highlights, your private cross-project preferences and availability, team answers, a plan, one previous typed exchange and a short description of the active topic. On-device speech recognition sends text to the selected chat service.

A [Realtime call](voice.md) sends audio and a compact work and memory summary to OpenAI. The agent can look up more context as needed. Mesiteia holds turn text temporarily to prepare a private recap. It stores useful summaries, notes, tasks, team records and usage information. It does not archive audio, raw transcripts, original files or complete chats.

A delegated task can use relevant private notes. The agent can look up an unfamiliar public term automatically. External search providers may see the search query. Filters can miss a sensitive term. Keep secrets out of the demo. Accepted tasks can continue after hangup. See [OpenAI’s data controls](https://developers.openai.com/api/docs/guides/your-data) for provider retention.

[See an agent standup](how-it-works.md) · [How the parts fit together](architecture.md) · [Back to the concept](README.md)
