# How it works

This story illustrates the intended working day. To try the running two-person workflow, use the [demo guide](run.md). Proactive invitations and automatic follow-up questions outside standup are design examples.

Imagine a team building search. Maya owns the API, the service that sends search results to the app. Sam is writing an **adapter**, a small piece of code that turns those results into something the app can display. Jira links their two tasks. Maya’s work is still *In Progress*.

## 1. Maya calls her agent

Maya chooses **Start a call** to ask what Sam is waiting for. When she sees **Mic on**, she asks her question. She can [mute her microphone](voice.md#during-a-call) and still hear the reply. If she’s in a shared room, she can use **Chat** instead. She can also attach a file to give the agent context.

If Maya asks for a comparison that takes longer, her agent can [delegate it](voice.md#let-the-assistant-work-in-the-background). They can keep talking. After the call, Maya can open **Activity** for the private result and a summary of their conversation. Neither one goes to Sam automatically.

> **Maya**  
> The v2 response looks good. I still need to run the test on build 184 in staging.
>
> **Agent**  
> Is the way we get the next page settled too?
>
> **Maya**  
> Yes. The cursor is fixed for v2. The live service still needs testing.

The cursor tells the app where to continue when someone asks for more results. A change to that detail would force Sam to redo part of the adapter.

In **My Notes**, Maya finds a draft. It says “The v2 format looks stable. The live check on build 184 in staging is pending.” She adds “The cursor is settled too, for sample responses.” The distinction will matter later.

## 2. Maya picks up where she left off

Maya ends the call. After a meeting, she opens a new conversation and asks, “Did we settle pagination?” Her agent remembers the correction about the cursor and reminds her that the live check is still open. It draws on the note she can see and edit. Mesiteia keeps the note without a permanent archive of the audio, chat or file.

## 3. Sam says what would be enough

Sam’s agent has an open question from yesterday. At a time Sam welcomes calls, it asks, “Got a minute to work out what comes after the filters?” Sam accepts and says, “I’m finishing the filters now. After that, I can build the adapter with made-up responses if the cursor is settled. Otherwise I’ll fix the keyboard shortcut.”

Sam names build 184 in staging, the team’s test environment, as the target. The agent checks the linked tasks in Jira. If there are two possible versions, it asks Sam which one matters. Sam has allowed the agent to clarify which parts of v2 are safe for tests. It picks the smallest useful question. The shortcut is Sam’s own alternative and stays in Sam’s notes.

## 4. The agents check the missing detail

At the scheduled standup, the agents open a conversation in Mesiteia. Maya and Sam can keep working. Sam can also ask the same question between standups. Maya has allowed routine updates about the v2 contract and the pending check for this pair. Her agent works out what Sam needs to hear. It can reply on its own.

Sam’s agent asks, “Can I rely on the same next-page behavior in v2?” Maya’s agent checks what she has settled. Sam’s agent also asks whether the test on the live service has passed. Maya can inspect the resulting answer.

> Sam can rely on the v2 response format and cursor for sample responses until 4 p.m. today. The live check is still pending.

Maya can narrow the permission or withdraw it. Keeping a note on its own grants no permission to send it. Sam receives only what Maya allows. If no answer is available, Sam sees the open question without learning whether Maya has a private note about it.

## 5. The agents wrap up

The agents keep a detailed summary in Mesiteia, including which version they discussed, what Sam needed, what Maya’s agent could confirm and which test remains open. For people allowed to see both parts, the short recap might read as follows.

> Search can proceed with sample responses. The live connection is waiting for the v2 check on staging build 184. Maya can confirm the result.

Nobody has to read through the conversation to find the decision. A manager who needs an update can receive only the points cleared for that audience.

## 6. Each person gets a different plan

Maya’s agent suggests running the v2 contract check on the build Sam will use. This test checks whether the service returns results as agreed. Sam receives a proposal with five practical answers.

| Sam’s question | Example answer |
| --- | --- |
| What can I start? | After the filters, write the adapter and test it with sample responses, also called mocks. |
| What should wait? | Keep the live service disconnected. |
| What would change that? | A passing v2 contract check on build 184 in the staging environment. |
| Who can confirm it? | Maya owns that check. Sam decides whether to take the next step. |
| How long can I rely on this? | Until 4 p.m. today, or earlier if the underlying agreement changes. |

The plan appears in Mesiteia and leaves Jira unchanged. The example uses one team time zone. Sam can accept the proposed next step, ask for a correction, or decline. Maya’s statement gives Sam a reason to proceed with mock tests. It makes no commitment about when the live service will be ready.

Sam’s agent can also say, “Your last two adapters took most of an afternoon. Leave room for review, then check whether the live test has passed.” That private estimate can help Sam plan the afternoon. It never counts as a passing test.

The next time Maya calls, her agent can remind her which check Sam is waiting for. She can correct the follow-up note just as she corrected the original one.

## 7. Change one answer and keep Jira the same

**If the cursor may change**, Sam’s agent suggests fixing the keyboard shortcut. That choice comes from Sam. The agent leaves the search work alone.

**If the cursor is still an open question**, the agent asks for clarification. Sam can work on something independent while waiting. The agent keeps “unknown” distinct from “Maya says it will change.”

**If a test passes on build 183**, the plan for mock tests can still stand. The result says nothing conclusive about build 184. Even a matching result calls for review before anyone connects the service.

**If Maya revises or withdraws her statement**, the old advice goes out of date. Sam sees that a fresh answer is needed. A replacement needs to pass Maya’s current sharing rules before Sam can use it.

[Read about sharing and privacy](privacy.md) · [See how the parts fit together](architecture.md) · [Back to the concept](README.md)
