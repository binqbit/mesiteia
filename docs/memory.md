# What does my agent know about me?

The [current demo](run.md) supports private call summaries, background tasks, notes, time-limited sharing, correction, withdrawal and removal. Period queries read recent notes on demand. Persistent period summaries, a separate disclosure history and direct agent requests are design goals.

Open **My Notes** or ask the agent directly. Two questions give you two different views.

## “What do you remember about me?”

Your private view includes what you’ve told the agent, what it thinks you might mean, and what other people have suggested. It shows the difference. You can see where a note came from, correct it, or ask the agent to forget it.

After a Realtime call, open **Activity → Call summaries** to review or delete the detailed recap. New conversations can use a short reminder, then look up a relevant passage when needed. See [what carries over](voice.md#what-the-next-call-remembers).

In the longer-term design, a daily recap brings together the decisions you made and the things you left open. Weekly and monthly summaries help it find older context, such as why you usually leave an extra morning for review. These summaries draw on the same notes. Repeating a guess in three summaries never turns it into a fact.

If you say “Forget the trip,” the agent may ask which trip you mean. Removing a note invalidates worker results that used it. Check **Activity** separately for any call summaries and task descriptions that mention the same subject. If you still want to keep Friday free, you can give that instruction separately.

## “What could you tell the people on this project?”

Choose a project and a person in **Shareable notes**. You can see the wording the agent could use, who could hear it, and how long permission lasts. You can narrow it or make it private. A separate history shows what was actually sent.

Suppose you’re helping two teams in the same workspace. Birch has booked three mornings for a release. Alder wants you to review a design.

Your agent can remember both commitments and suggest Thursday afternoon. If you allow availability updates in Alder, its team might hear this.

> I can review the design on Thursday afternoon. Would that work?

Alder doesn’t need to know about Birch, the release or how many hours you’ve set aside. Your personal memory stays within this workspace. A second workspace starts separately.

## “Can you find out while we talk?”

Your agent can check an authorized task or ask a teammate’s agent. It can say “I’ve sent the question. I’m waiting for a reply” once it has actually sent the request. You can keep talking or end the call. If the answer arrives later, the agent can bring it up next time, provided it’s still allowed to use it.

## “How much time do we have left?”

The workspace organizer pays for AI use. Each person has a daily allowance, and the team keeps a separate reserve for standup. When your allowance runs low, the agent can suggest a shorter update and save the important points first. If voice becomes unavailable, you can still type a note, review saved work and change your sharing settings.

[Read about privacy](privacy.md) · [See a working day](how-it-works.md) · [Back to the concept](README.md)
