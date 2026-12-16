# What your agent can say for you

The [running workflow](architecture.md) has two participants and a fixed set of shareable statements. Owners approve the exact preview. The broader reporting arrangements below describe the product design.

A useful assistant needs room to understand the whole story. A teammate often needs just enough information to make a decision. Mesiteia asks what the other person needs to know and what you’ve allowed your agent to say.

## Before you call

The landing page links to the privacy policy. Using the demo means you accept that policy. Guests can change roles, so use fictional data. The session cookie lets you reload your workspace. The browser stores your theme preference separately.

The call label shows whether audio goes to OpenAI or stays on the device. **Start a call** begins the connection and the browser controls microphone access. An OpenAI call can use project context and excerpts from four private notes. On-device recognition sends text to the selected chat service. Paid text chat can use a file excerpt, relevant work, a plan, six recent notes and one previous exchange. [Voice controls](voice.md) and [provider settings](run.md#enable-openai) explain the choices.

Mesiteia keeps saved notes, sharing choices, standups and usage records. It does not retain audio, complete chat logs or original files. A note can contain words you typed or spoke. Removing it cannot erase information already sent to a provider or seen by another person.

## A day away

You tell your agent you’re taking Friday off to snowboard after New Year’s. That helps it avoid planning a handoff while you’re away. If you’ve allowed availability updates, it can tell the team, “I can’t cover Friday’s review. Could we move it to Thursday?”

The destination, the trip, and the rest of your conversation stay private. If you’re only thinking about going, the agent asks whether to keep Friday open before treating it as a day off.

## A problem someone needs to know about

Suppose you tell your agent, “I think I deployed the wrong version. Please tell the team to check staging, but keep this conversation private.”

Within the team’s reporting rules, the update could read like this.

> Staging may be running the wrong version. Please check the deployed build before testing search.

That gives the team a reason to act. It keeps the uncertainty clear and leaves out a personal admission. A required incident report still follows the team’s process. The agent must preserve facts people need to respond, including the source when policy requires it.

Someone may still work out who was involved from the task, the timing, or a deployment record. Mesiteia cannot promise anonymity. Its purpose is to make it easier to raise problems early while respecting personal boundaries.

## A manager asks for an update

If you say “Keep the reason private, but tell Jo where the task stands,” your agent can share the permitted status and next check. Your private estimate, conversation and reasons stay out of the reply. If you tell it to keep the whole matter private, it cannot pass that information along as a hint or a paraphrase.

## You stay in control

You can let the agent handle routine work updates within agreed limits. It decides which details are necessary for each question. When the boundary is unclear, it asks you privately or leaves the question open. You can [inspect the notes it uses](memory.md), change what you allow, or withdraw an earlier answer.

When a permission ends, the agents must stop relying on that information. Plans that depend on it need review. People may remember something they saw earlier, so deciding what belongs in the first message matters.

[See an agent standup](how-it-works.md) · [How the parts fit together](architecture.md) · [Back to the concept](README.md)
