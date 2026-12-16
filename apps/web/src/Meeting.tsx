import { Fragment } from 'react'
import { ChevronDown, ClipboardList, LockKeyhole, UsersRound } from 'lucide-react'
import type { State, Standup } from '../../../libs/common/contract'
import type { MeetingTurn, Preparation } from '../../../libs/common/meeting'
import { Avatar } from './ui'

const phases: Record<NonNullable<MeetingTurn['phase']>, string> = {
  update: 'Team update',
  clarify: 'Questions and answers',
  sync: 'Coordinating the work',
  handoff: 'Follow-ups',
}

function Points({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null
  return (
    <>
      <h3>{title}</h3>
      <ul>
        {items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </>
  )
}

export function TalkingPoints({ preparation }: { preparation: Preparation }) {
  return (
    <details className="panel talking-points">
      <summary>
        <LockKeyhole />
        My talking points <ChevronDown aria-hidden="true" />
      </summary>
      <small>Private preview. Your agent can skip questions the team has already answered.</small>
      <Points title="Ready to share" items={preparation.facts} />
      {!preparation.facts.length && <p>No current work updates to share.</p>}
      <Points title="Possible questions" items={preparation.questions} />
    </details>
  )
}

export function Meeting({ selected, names }: { selected: Standup; names: State['names'] }) {
  if (selected.status !== 'ready') return null
  const { meeting, discussion } = selected
  return (
    <article className="panel meeting">
      <div className="eyebrow">
        <UsersRound />
        Shared recap
      </div>
      <p>{selected.recap || 'There is no shared update yet.'}</p>
      {meeting && (
        <>
          <Points title="Next steps together" items={meeting.coordination} />
          {!!meeting.openQuestions.length && (
            <>
              <h3>Still to confirm</h3>
              <ul>
                {meeting.openQuestions.map(({ role, question }, index) => (
                  <li key={index}>
                    <strong>{names[role]}</strong> · {question}
                  </li>
                ))}
              </ul>
            </>
          )}
          <details>
            <summary>
              <UsersRound /> Team updates <ChevronDown aria-hidden="true" />
            </summary>
            {meeting.updates.map(({ role, facts }) => (
              <div key={role} className="exchange">
                <Avatar role={role} name={names[role]} />
                <div>
                  <strong>{names[role]}</strong>
                  <p>{facts.join(' ') || 'No confirmed update.'}</p>
                </div>
              </div>
            ))}
          </details>
        </>
      )}
      {!!discussion.length && (
        <details>
          <summary>
            <ClipboardList /> Detailed report <ChevronDown aria-hidden="true" />
          </summary>
          {discussion.map(({ role, text, phase }, index) => (
            <Fragment key={index}>
              {phase && phase !== discussion[index - 1]?.phase && (
                <h3 className="phase">{phases[phase]}</h3>
              )}
              <div className="exchange">
                <Avatar role={role} name={names[role]} />
                <div>
                  <strong>{names[role]}’s agent</strong>
                  <p>{text}</p>
                </div>
              </div>
            </Fragment>
          ))}
        </details>
      )}
    </article>
  )
}
