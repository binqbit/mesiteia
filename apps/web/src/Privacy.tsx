import { Dialog } from './ui'

export function Privacy({ close, demo }: { close: () => void; demo: boolean }) {
  return (
    <Dialog title="Privacy policy" close={close}>
      {demo && (
        <p>
          <strong>Use fictional details.</strong> Anyone who can open this local demo can switch
          people and read their saved notes. Alder and Birch have separate data. A session cookie
          remembers your selection. Your browser stores your theme.
        </p>
      )}
      <p>
        <strong>Conversations.</strong> Mesiteia keeps notes, sharing choices, standups and usage
        records. It does not save recordings, chat transcripts or original attachments. A note may
        contain words you spoke or typed. Review or delete it in My notes.
      </p>
      <p>
        <strong>Voice.</strong> Starting an OpenAI call streams microphone audio and project context
        to OpenAI. The agent may request four recent notes. Mute or end the call at any time.
        On-device speech uses local audio processing and sends recognized text to your selected chat
        service.
      </p>
      <p>
        <strong>Chat.</strong> When labeled OpenAI, messages, excerpts, up to six recent notes,
        related work, the current plan and one previous exchange may go to OpenAI. Rule-based chat
        runs locally. OpenAI features use the organizer’s paid allowance and are subject to the
        provider’s data policies.
      </p>
      <p>
        <strong>Standups.</strong> Agents use shared work details and accessible issues. You can
        withdraw sharing in My notes. People may remember what they already saw.
      </p>
    </Dialog>
  )
}
