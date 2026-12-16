import { Dialog } from './ui'

export function Privacy({ close, demo }: { close: () => void; demo: boolean }) {
  return (
    <Dialog title="Privacy policy" close={close}>
      {demo && (
        <p>
          <strong>Use fictional details.</strong> Anyone who can open this local demo can switch
          people and read their notes, tasks and call summaries. Alder and Birch have separate data.
          A session cookie remembers your selection. Your browser stores your theme.
        </p>
      )}
      <p>
        <strong>Conversations.</strong> Mesiteia keeps notes, sharing choices, standups and usage
        records. It does not save recordings, chat transcripts or original attachments. A note may
        contain words you spoke or typed. Review or delete it in My notes.
      </p>
      <p>
        <strong>Voice.</strong> A live call sends audio, work context, recent call reminders and
        task updates to OpenAI. The assistant can look up relevant note and summary excerpts. Muting
        stops your microphone. Asking the assistant to stay quiet leaves it listening. On-device
        speech sends recognized text to your selected chat service.
      </p>
      <p>
        <strong>Call memory.</strong> OpenAI transcribes speech during a live call. Mesiteia uses
        that text temporarily to prepare a detailed private summary, including agreements and
        communication preferences. Review or delete summaries and tasks in Activity. Deleting a
        summary leaves separate notes and tasks intact.
      </p>
      <p>
        <strong>Background work.</strong> The assistant can look up public terms automatically.
        Search queries can reach external search providers. Private analysis can use up to four
        matching note excerpts. Work you delegate can continue after the call and use your workspace
        allowance. Avoid sharing secrets.
      </p>
      <p>
        <strong>Chat.</strong> When labeled OpenAI, messages, excerpts, up to six recent notes,
        recent call reminders, task updates, work items, a plan and one previous exchange may go to
        OpenAI. Rule-based chat runs locally. OpenAI features use the organizer’s paid allowance and
        are subject to the provider’s data policies.
      </p>
      <p>
        <strong>Standups.</strong> Agents use shared work details and accessible issues. You can
        withdraw sharing in My notes. People may remember what they already saw.
      </p>
    </Dialog>
  )
}
