# How it works

Maya is building a search service. Sam is writing the **adapter**, the code that turns its responses into results people can see in the app. Jira still says the service is *In Progress*. Sam has a more specific question. Can he start testing the adapter today?

You can follow their day in the [local demo](run.md). Choose **Alder** for Maya and Sam or **Birch** to include their teammate Jo. Choose **Log in** and use the profile menu to switch people. Anyone at this computer can try each role, so use fictional details. In an [installed Jira app](jira.md), open **Apps → Mesiteia** with your own Atlassian account. Choose a task that blocks another task in your project. The [Jira walkthrough](codegeist.md#reviewer-walkthrough) starts with empty notebooks and keeps the same two Jira statuses throughout.

The example works in text with `npm run demo:offline`. The demo starts with two shared updates that last 48 hours. OpenAI adds free-form chat, [live calls](voice.md) and help with summaries and standup priorities when the organizer has enabled and funded those features.

## 1. Maya talks to her assistant

Maya opens **Assistant** and types an update. On a call, she can give the same update in her own words.

> Remember the response format is stable. The cursor is fixed. I still need to test v2 on staging build 184.

The cursor tells the app where to continue when someone asks for the next page. Sam needs it to stay the same while he builds the adapter. He can test with sample responses while Maya checks the real service in the team's staging environment.

Maya can also talk through personal plans. She types “Remember I'm busy Friday because of a Birch release.” In **My notes → Shared details**, she sees the exact sentence her assistant can use.

> Unavailable on Friday.

A clear work update, blocker or weekday absence from chat or a call can be shared with the project team automatically for 48 hours. The reason for Maya's absence stays in her notebook. To keep the entire update out of team conversations, Maya can include “Keep this private” in the same message. She can also write directly in **My notes**. A note created or edited there stays private until she chooses **Preview & share** and a time limit.

## 2. Maya picks up where she left off

Later, Maya asks “What should I work on next?” Then she opens **My notes → Memory**. **Today so far** draws on short chat summaries, saved notes, call summaries and assignments. A chat that already produced a note can appear through that note. The local assistant recognizes a few topics, such as reviewing the board or planning a handoff. It won't remember every remark.

The week and month update as the days fill in. Maya can ask “Show me my weekly summary” or choose an earlier date. A new conversation can start with highlights from today, yesterday, this month and last month, plus preferences she has shared. On a funded call, she can ask the assistant to look up an earlier day.

After a live call, **Activity** shows the private summary when processing succeeds. If Maya delegated a task, she can check its progress there too. Mesiteia keeps no recording, raw transcript or permanent chat log. **New chat** clears the screen, the temporary chat topic and the language hint. To remove saved information, Maya deletes the relevant chat memory, note, summary or task. A separate record of the same fact may still exist.

## 3. Sam asks a question before standup

Switch to Sam and type “Ask Maya about the cursor.” Maya’s assistant already has a list of the facts available to this team. It checks that the cursor update is still valid and can answer immediately.

> The pagination cursor is stable.

Only Sam and Maya see this exchange in **Standup → Agent messages**. The assistants use a standard question for the selected topic. Sam's original message and private explanation stay out of the exchange. If the answer is missing or contradictory, Maya sees **For you to confirm**. An update from Maya can change the answer while the question is open.

Sam can also say “Tell Maya I accepted the task.” Her assistant receives an acknowledgement. No email goes out and the Jira issue stays unchanged.

## 4. The agents meet

In **Standup → My talking points**, Sam sees the updates his agent can share and questions it might ask. Choose **Run standup** to see the result now. For automatic meetings, the team first has a full day to work. Mesiteia looks for a quiet time across participants' local hours and recent activity. Anyone can pause the schedule with **Daily standup**.

When the meeting starts, each assistant takes a fresh copy of its permitted talking points. That is all it brings to the discussion. Open **Detailed report** to follow the conversation.

1. Each agent gives an update. A teammate with no confirmed news can still take part.
2. The agents ask about missing details. An answer can make a planned question unnecessary.
3. They compare the updates. Sam can use samples, but the live connection still needs verification. A Friday handoff would clash with Maya's availability.
4. They leave questions for the people who can answer them. In Birch, switch to Jo, type “My task is blocked” and run standup again. Jo gets a question about what would help.

**Shared recap** brings together the decision, next steps and remaining questions. **Team updates** shows what each agent contributed. People with access to the project can see who gave each update. Leaving out a private reason does not make the speaker anonymous.

## 5. Each person gets a different plan

Back in **Assistant**, type “Good morning” while the meeting is current. Compare the briefing as Maya and Sam.

| Maya | Sam |
| --- | --- |
| Verify the format and cursor on the intended build. | Finish the filters, then test the adapter with sample responses. |
| Confirm the staging result before a live review. | Keep the service disconnected until the check and review. |

Sam can accept or decline his proposal inside Mesiteia. The report lasts up to a day and can expire earlier if a shared update expires. Removing a permission can invalidate the plan immediately. A teammate may still remember an answer they saw earlier.

## 6. Change one answer and keep Jira the same

As Maya, type “The cursor will change.” Check the automatic update. It replaces the old cursor fact and leaves the format alone. Run standup again and read the reason beside the plan. Sam can now work on the independent keyboard shortcut. That alternative appears only in Sam's plan.

If you separately share conflicting versions through **Preview & share**, the agents ask for clarification. To test a different uncertainty, open **Jira work** in the demo. A simulated pass on build 183 leaves build 184 unverified. Even a matching pass leads to human review before anyone connects the service.

## 7. Try a different kind of work

In Jira, link a migration to a dashboard release. The migration owner says “My task is complete.” The dashboard owner says “I am blocked.” The next standup asks what is still missing. The Jira link tells the agents who depends on whom. The owners’ updates determine which question to ask.

[Read about sharing and privacy](privacy.md) · [See how the parts fit together](architecture.md) · [Back to the concept](README.md)
