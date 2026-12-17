import { useState } from 'react'
import { ArrowRight, ArrowUpRight, MessageCircle, Send } from 'lucide-react'
import { acknowledgements, questions } from '../../../libs/common/topics'
import type { ColleagueRequest, ColleagueTopic, Exchange } from '../../../libs/common/colleagues'
import { Avatar, dateLabel, Dialog, teammates, type ScreenProps } from './ui'
import './meeting.css'

const topics: Record<ColleagueTopic, string> = {
  status: 'Task status',
  format: 'Response format',
  cursor: 'Pagination',
  staging: 'Staging check',
  adapter: 'Search adapter',
  availability: 'Availability',
  blockers: 'Blockers',
}

function Message({
  exchange,
  state,
  go,
}: Pick<ScreenProps, 'state' | 'go'> & { exchange: Exchange }) {
  const { from, to, question, answer, createdAt, followUp } = exchange
  return (
    <div className="agent-message">
      <small className="row">
        <Avatar name={state.names[from]} role={from} />
        <span>
          <strong>
            {state.names[from]} → {state.names[to]}
          </strong>
          <time dateTime={createdAt}>{dateLabel(createdAt, true, state.timeZone)}</time>
        </span>
      </small>
      <p>{question}</p>
      <p className="agent-answer">{answer}</p>
      {followUp && (
        <>
          <small>For you to confirm</small>
          <p>{followUp}</p>
          <button className="plain accent" onClick={() => go('notes')}>
            Review my notes <ArrowUpRight />
          </button>
        </>
      )}
    </div>
  )
}

function MessageDialog({ state, busy, run, go, close }: ScreenProps & { close: () => void }) {
  const peers = teammates(state)
  const [to, setTo] = useState(peers[0])
  const [intent, setIntent] = useState<ColleagueRequest['intent']>('ask')
  const [selection, setTopic] = useState<ColleagueTopic>('status')
  const [status, setStatus] = useState('')
  const target = peers.find((role) => role === to)
  const recipient = target && state.names[target]
  const options = intent === 'ask' ? questions : acknowledgements
  const api = state.mode !== 'LIVE' || state.preparation?.kind === 'api'
  const available = (Object.keys(options) as ColleagueTopic[]).filter(
    (key) => api || key === 'status' || key === 'availability' || key === 'blockers',
  )
  const topic = available.includes(selection) ? selection : 'status'
  const message = options[topic]
  const exchanges = state.exchanges ?? []

  async function send() {
    if (busy || !recipient || !message) return
    setStatus('')
    const result = await run({ type: 'colleague', request: { recipient, intent, topic } })
    if (!result) return
    setStatus(
      result.exchangeId
        ? 'Conversation updated below.'
        : (result.reply ?? 'Check the latest messages.'),
    )
  }

  return (
    <Dialog title="Agent messages" close={close}>
      <p>
        Only the wording shown here goes to your teammate’s assistant. You can also ask in chat or
        on a call.
      </p>
      <form
        className="agent-form"
        onSubmit={(event) => {
          event.preventDefault()
          void send()
        }}
        onChange={() => setStatus('')}
      >
        <label>
          Send to
          <select
            value={target ?? ''}
            disabled={busy}
            onChange={(event) => setTo(event.target.value as typeof to)}
          >
            {!target && (
              <option value="" disabled>
                Select a teammate
              </option>
            )}
            {peers.map((role) => (
              <option key={role} value={role}>
                {state.names[role]}’s agent
              </option>
            ))}
          </select>
        </label>
        <div className="row">
          <label>
            Message
            <select
              value={intent}
              disabled={busy}
              onChange={(event) => {
                const next = event.target.value as ColleagueRequest['intent']
                setIntent(next)
                if (next === 'accepted' && !acknowledgements[topic]) setTopic('status')
              }}
            >
              <option value="ask">Question</option>
              <option value="accepted">Task accepted</option>
            </select>
          </label>
          <label>
            Topic
            <select
              value={topic}
              disabled={busy}
              onChange={(event) => setTopic(event.target.value as ColleagueTopic)}
            >
              {available.map((key) => (
                <option key={key} value={key}>
                  {topics[key]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <blockquote>{message}</blockquote>
        <button className="primary" disabled={busy || !message || !recipient}>
          <Send /> Send to agent
        </button>
        <small role="status">{status}</small>
      </form>
      {!!exchanges.length && (
        <section aria-label="Recent agent messages">
          <h3 className="eyebrow">
            <MessageCircle />
            Recent messages
          </h3>
          <small>Answers reflect current sharing permissions.</small>
          {exchanges.map((exchange) => (
            <Message key={exchange.id} exchange={exchange} state={state} go={go} />
          ))}
        </section>
      )}
    </Dialog>
  )
}

export function AgentMessages(props: ScreenProps) {
  const [open, setOpen] = useState(false)
  const count = (props.state.exchanges ?? []).filter((item) => item.followUp).length
  return (
    <>
      <button className="plain" onClick={() => setOpen(true)} aria-label="Agent messages">
        <MessageCircle /> Agent messages
        {count ? <span className="count">{count}</span> : <ArrowRight />}
      </button>
      {open && <MessageDialog {...props} close={() => setOpen(false)} />}
    </>
  )
}
