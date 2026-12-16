# Mesiteia

**Talk to your personal agent. Let the agents run standup.**

Maya is working on search. Sam needs her API to build the app. Jira says *In Progress*, but it can’t tell Sam whether the response format is stable enough to start. A conversation with Maya can.

Mesiteia gives each person a private notebook and an assistant. The assistants compare the details their owners have agreed to share and bring back a plan for each person. Maya sees the check she still needs to run. Sam learns whether to start with sample data or pick up another task.

## Try it in two minutes

Use a current **Node.js 24 LTS** release with npm. From the repository root, run one command.

```sh
npm run demo
```

Open [Mesiteia at 127.0.0.1:3180](http://127.0.0.1:3180). The first run installs dependencies. Choose **Alder** or **Birch**, then **Log in**. Each demo workspace has its own notes and standups. You can get started without a Jira site, Docker, registration or an API key. Use fictional information because guests can switch between both people.

**For a fully local rehearsal**, use `npm run demo:offline` instead. With an `OPENAI_API_KEY` in the environment or root `.env`, the regular demo enables paid [voice calls](docs/voice.md) by default. Calls can start private background work, look up public facts and generate a summary. Accepted tasks can continue after hangup and resume when you restart with voice enabled.

1. As **Maya**, type “Remember I’m away Friday to go snowboarding.” Open **My notes → Preview & share**. Sam can hear “Unavailable on Friday.” The trip stays in Maya’s notebook.
2. Open **Standup** and run it. Expand **Detailed report**. Switch to **Sam** using the profile menu and read his plan for the adapter.
3. Switch back to **Maya**. Edit her original search note to read “The format is stable, but the cursor will change.” Review the new wording, share it with Sam and run another standup. See what Sam should do next while the Jira board stays the same.

This is a local rehearsal with two fictional identities and a simulated board. It uses real storage, sharing rules and background jobs. The default assistant recognizes English work updates and explicit notes using local rules. The standup follows a defined dependency check. For open-ended conversation, see [OpenAI text and voice settings](docs/run.md#enable-openai). The app keeps Jira read-only in both modes.

With Realtime enabled, try asking “Prepare a short test plan for staging build 184 while we talk.” Once the assistant accepts, end the call and open **Activity** to check the task and the private call summary. Mesiteia saves no audio or raw transcript.

## Choose a setup

- [Run, reset and test the local demo](docs/run.md)
- [Try the full PostgreSQL and Kafka stack](docs/compose.md)
- [Connect real Jira Cloud work through Atlassian Forge](docs/jira.md)
- [Use voice and understand where speech goes](docs/voice.md)

## Explore the project

[Product concept](docs/README.md) · [A working day](docs/how-it-works.md) · [Memory](docs/memory.md) · [Privacy](docs/privacy.md) · [Architecture](docs/architecture.md)

Mesiteia is a Codegeist 2026 project. The current build covers one two-person dependency. The product stories also describe longer-term goals such as proactive calls and personal estimates.
