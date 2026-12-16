# How the parts fit together

The personal agent can help someone resume work after a break. A standup brings several agents together around a question. Each person keeps their own notebook. The shared part of the discussion starts with a question or answer that someone has agreed to send.

## The personal agent listens and checks

A call, message, or file can help an agent understand a person’s work. [Personal memory](memory.md) brings useful details into later conversations. An agent can also invite its owner to talk. The microphone stays off until the owner accepts. The owner can inspect and correct the notes that carry over to the next conversation. Preferences such as “keep answers short” stay with that person.

Jira helps the agent find the work being discussed, its assignee, and the task that depends on it. Mesiteia checks whether the teammate has chosen to participate. A name in Jira alone cannot answer that question. When someone points to a particular change or test result, the agent can use it only if access permits. If “done” could mean several things, the agent asks which part is finished.

## The discussion has a limited audience

```mermaid
flowchart TB
    A["Sam’s agent"] -->|Question| C["Agent standup"]
    B["Maya’s agent"] -->|Answer| C
    C -->|Missing detail| D["Ask the owner"]
    D -->|Permitted reply| C
```

The two agents need a common goal and permission to discuss the linked work. Each person decides what their agent may contribute. That permission covers a particular audience, task, purpose, and period of time. Someone joining a standup gains no automatic access to earlier conversations.

The discussion can happen at standup or in response to a single question. Either way, the agents can ask for a missing detail and wait. A manager may see an agreed result when included in its audience. Private notes, files, and call transcripts stay out of the discussion.

## One summary, different personal updates

```mermaid
flowchart TB
    S["Standup results"] -->|Shared points| U["Team summary"]
    S -->|Allowed reply| H["Personal agent"]
    H --> P["Private plan"]
    P -->|Facts change| R["Review the plan"]
    R -->|Ask again| H
```

When the agents finish, they collect the points everyone in the agreed audience may see. The recap says what can move forward, what still needs checking, and which questions need a person. A detail approved only for Sam stays out of a wider team summary. The agents keep a detailed summary inside Mesiteia for later planning. Each point keeps its own audience and time limit. An agent reviewing an older standup has to check again what it may still use. The team sees a shorter recap.

Each agent also records useful follow-ups for its own person. If a teammate supplied the information, the note keeps that distinction. A later correction can change the next conversation.

## The plan goes back to its owner

Each agent combines the permitted answer with its owner’s own choices. This is why Sam can get a suggestion about a keyboard shortcut without Maya learning about that task. People can confirm their own next steps. A proposed handoff still needs the people involved to agree.

A plan also records what would make it unsafe to follow. A changed answer, an expired permission, or a different version can send the question back for review. The app checks access whenever someone opens a plan. A person who loses access cannot reopen the affected plan. Withdrawing a statement stops further use, although it cannot make someone forget what they already saw.

[What stays private](privacy.md) · [Walk through a change of plan](how-it-works.md) · [Back to the concept](README.md)
