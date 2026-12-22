# Mesiteia

**Talk to your personal agent. Let the agents run standup.**

Maya is working on search. Sam needs her API to build the app. Jira says *In Progress*, but it can’t tell Sam whether the response format is stable enough to start. A conversation with Maya can.

Mesiteia gives each person a private notebook and an assistant. The agents turn conversations into private notes. Before standup each agent prepares a short list of work facts its owner can share. The agents compare those lists and bring back a plan and a reason for each person. Maya sees the check she still needs to run. Sam learns whether to start with sample data or pick up another task.

**For Codegeist reviewers** · [Install in Jira Cloud](docs/jira.md#for-judges) · [Try the two-issue walkthrough](docs/codegeist.md#reviewer-walkthrough) · [See verification status](docs/forge-readiness.md). The production installation link is pending.

**Already in Jira?** Open [Apps → Mesiteia → Open private assistant](docs/jira.md#start-a-private-conversation) to call or chat without linking tasks.

**For a quick call** · Run `npm run desktop` to go straight to the [desktop assistant](docs/desktop.md). With an OpenAI key in your environment or root `.env`, press **Start a call**. Paid usage applies. Use `npm run desktop:offline` for a local chat rehearsal. In the Forge app, open your assigned Jira issue and choose **••• → Open Mesiteia assistant**. A single matching handoff opens directly.

## Try it in two minutes

Use a current **Node.js 24 LTS** release with npm. From the repository root, run one command.

```sh
npm run demo
```

Open [Mesiteia at 127.0.0.1:3180](http://127.0.0.1:3180). The first run installs dependencies. Choose **Alder** or **Birch**, then **Log in**. Each demo workspace has its own notes and standups. You can get started without a Jira site, Docker, registration or an API key. Use fictional information because a guest can switch between everyone on the team. Alder has Maya and Sam. Birch adds Jo.

**For a fully local rehearsal**, use `npm run demo:offline` instead. With an `OPENAI_API_KEY` in the environment or root `.env`, the regular demo enables paid chat and [voice calls](docs/voice.md) by default. Calendar summaries and standups can also spend the organizer’s allowance while the browser is closed. Calls can start private background work, look up public facts and generate a summary. Accepted tasks can continue after hangup and resume when you restart with voice enabled.

1. As **Maya**, type “Remember I’m away Friday to go snowboarding.” Look in **My notes → Shared details**. Her agent can say “Unavailable on Friday.” The reason stays private.
2. Ask “What should I work on next?” Look in **My notes → Memory** for today’s recap. Type “Ask Sam about the adapter” to hear what his assistant can confirm.
3. In **Standup**, open **My talking points** and choose **Run standup**. Read the detailed report, then switch to **Sam** in the profile menu. Say “Good morning” to get his plan.
4. Return to **Maya** and type “The pagination cursor will change.” Run another standup. Compare Sam’s new plan with his original one. The board stayed the same.

Clear work updates from chat and calls can reach the team automatically for 48 hours. Include “Keep this private” in a message to withhold it. The chat shows the exact wording, expiry and **Withdraw sharing**. Use **My notes** to check or correct older updates. A note written directly there starts private.

The demo uses a simulated board, persistent storage and real background jobs. Local rules handle common work updates, questions and dictated notes. You can [chat in English, Ukrainian or Russian](docs/voice.md#which-language-will-i-hear) and mix in terms from another language. For open-ended conversation, see [OpenAI settings](docs/run.md#enable-openai). The [Jira integration](docs/jira.md) is read-only. On another pair of tasks, try reporting a completed migration while the dashboard owner is still blocked. The agents ask what the second person still needs.

With Realtime enabled, try asking “Prepare a short test plan for staging build 184 while we talk.” Once the assistant accepts, end the call and open **Activity** to check the task and the private call summary. Mesiteia saves no audio or raw transcript.

## Choose a setup

- [Open and package the desktop assistant](docs/desktop.md)
- [Run, reset and test the local demo](docs/run.md)
- [Try the full PostgreSQL and Kafka stack](docs/compose.md)
- [Build, deploy and share the Forge app](docs/jira.md#for-the-organizer)
- [Use voice and understand where speech goes](docs/voice.md)

## Explore the project

[Product concept](docs/README.md) · [A working day](docs/how-it-works.md) · [Memory](docs/memory.md) · [Privacy](docs/privacy.md) · [Architecture](docs/architecture.md)

Mesiteia is a Codegeist 2026 project. The current build coordinates a team around one linked dependency. The product stories also describe longer-term goals such as proactive calls and personal estimates.
