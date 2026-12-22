import { Dialog } from './ui'

export function Privacy({ close, demo }: { close: () => void; demo: boolean }) {
  return (
    <Dialog title="Privacy policy" close={close}>
      {!demo && (
        <p>
          <strong>Jira Cloud.</strong> The private assistant uses your Jira account and site to keep
          a separate notebook. It does not receive task details or share updates with your team.
          When you choose a handoff, Mesiteia reads linked work with Jira permissions. The Mesiteia
          service receives selected issue keys, titles, statuses and participant identities. Each
          participant’s access can be checked when a teammate opens the handoff. Mesiteia never
          writes to Jira. If the embedded page blocks your microphone, you can open a separate call
          tab. Keep the one-time link private. The tab asks for your microphone only when you start
          the call.
        </p>
      )}
      {demo && (
        <p>
          <strong>Use fictional details.</strong> Anyone who can open this local demo can switch
          people and read their notes, messages, tasks and summaries. Alder and Birch have separate
          data. A session cookie remembers your selection. Your browser stores your theme.
        </p>
      )}
      <p>
        <strong>Conversations.</strong> Mesiteia keeps notes, sharing choices, standups and usage
        records. It does not save recordings, chat transcripts or original attachments. A note may
        contain words you spoke or typed. Review or delete it in My notes.
      </p>
      <p>
        <strong>Between conversations.</strong> With OpenAI chat enabled, Mesiteia can automatically
        send excerpts from private notes, chat and call summaries and tasks to OpenAI to refine
        daily, weekly and monthly summaries. This uses your daily allowance even when your browser
        is closed. Marking an update private keeps it out of team discussions. Your agent can still
        use it for personal memory.
      </p>
      <p>
        <strong>Voice.</strong> A live call sends audio and work context to OpenAI. This can include
        teammate names, recent agent replies, private summaries and task updates. The assistant can
        look up relevant note and summary excerpts. Muting stops your microphone. Asking the
        assistant to stay quiet leaves it listening. On-device speech sends recognized text to your
        selected chat service.
      </p>
      <p>
        <strong>Call memory.</strong> OpenAI transcribes speech during a live call. Mesiteia uses
        that text temporarily to prepare a detailed private summary, including agreements and
        communication preferences. Review or delete summaries and tasks in Activity. Deleting a
        summary leaves separate notes and tasks intact.
      </p>
      <p>
        <strong>Personal memory.</strong> Mesiteia combines short chat summaries, call summaries,
        notes and tasks into day, week and month views. Review these summaries and remove chat
        memories in My notes → Memory. Other records of the same fact may remain.
      </p>
      {!demo && (
        <p>
          <strong>Across my projects.</strong> Your assistant can carry preferences and recent
          availability across handoffs on this Jira site. These details are for your own use. They
          cannot grant sharing permission in another project. Removing a detail from this view
          leaves the original note in place.
        </p>
      )}
      <p>
        <strong>Team coordination.</strong> In a Jira handoff, your assistant can automatically
        prepare clear work updates, blockers and availability. Teammates’ agents can use these facts
        for up to 48 hours. They cannot search your private notes. Messages to other agents use
        short, standard questions and updates. Say “Keep this private” to keep an update out of team
        discussions. Review and withdraw shared facts in My notes. Withdrawal stops future use.
        People may remember what they already saw.
      </p>
      <p>
        <strong>Daily standup.</strong> The team’s agents meet automatically after the first day.
        Before each standup, your assistant prepares a brief from current shared facts. Only that
        brief goes into the discussion. Mesiteia uses your browser’s time zone and hourly activity
        counts to find a quiet time. You can turn this off in Standup. With OpenAI chat enabled,
        agents can use the team’s paid reserve to prioritize questions. OpenAI receives numbered
        participants, shared updates and suggested questions for that step.
      </p>
      <p>
        <strong>Background work.</strong> The assistant can look up public terms automatically.
        Search queries can reach external search providers. Private analysis can use up to four
        matching note excerpts. Work you delegate can continue after the call and use your workspace
        allowance. Avoid sharing secrets.
      </p>
      <p>
        <strong>Chat.</strong> Chat uses OpenAI when your workspace has a key and chat is enabled.
        Messages, excerpts, teammate names, recent agent replies, up to six recent notes, personal
        summaries, task updates, work items, a plan, one previous exchange and a short recap of this
        chat’s topic may go to OpenAI. Rule-based chat runs locally. OpenAI features use the
        organizer’s paid allowance and are subject to the provider’s data policies.
      </p>
    </Dialog>
  )
}
