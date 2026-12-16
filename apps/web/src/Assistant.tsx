import { useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  ArrowUpRight,
  AudioLines,
  CheckCircle2,
  FileText,
  LoaderCircle,
  LockKeyhole,
  Mic,
  MicOff,
  Paperclip,
  Phone,
  PhoneOff,
  Route,
  ShieldCheck,
  UsersRound,
  X,
} from 'lucide-react'
import { request } from './api'
import type { Action } from '../../../libs/common/contract'
import { Dialog, firstName, type ScreenProps } from './ui'
import { Orb } from './Orb'
import { useVoice } from './voice'

type Attachment = { name: string; text: string }
type Turn = {
  question: string
  answer: string
  source: 'chat' | 'voice'
  noteId?: string
  planId?: string
  continuation?: string
}
type AssistantProps = ScreenProps & {
  visible: boolean
  privacy: () => void
  refresh: () => Promise<void>
}

function AttachmentDialog({
  file,
  attach,
  close,
}: {
  file: Attachment
  attach: (file: Attachment) => void
  close: () => void
}) {
  const [text, setText] = useState(file.text)
  return (
    <Dialog title="Preview an excerpt" close={close}>
      <strong className="file-name">
        <FileText />
        {file.name}
      </strong>
      <p>
        Keep only the text you need. The excerpt travels with your next message. The original file
        stays on this device.
      </p>
      <textarea
        autoFocus
        aria-label="File excerpt"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={8}
      />
      <div className={text.length > 8000 ? 'warning' : 'muted'}>
        {text.length.toLocaleString()} / 8,000 characters
      </div>
      <footer>
        <button className="plain" onClick={close}>
          Cancel
        </button>
        <button
          className="primary"
          disabled={!text.trim() || text.length > 8000}
          onClick={() => attach({ ...file, text })}
        >
          Use excerpt
        </button>
      </footer>
    </Dialog>
  )
}

export function Assistant({ visible, privacy, state, run, busy, go, refresh }: AssistantProps) {
  const [text, setText] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const [thinking, setThinking] = useState(false)
  const [file, setFile] = useState<Attachment>()
  const [preview, setPreview] = useState<Attachment>()
  const [fileError, setFileError] = useState('')
  const [consent, setConsent] = useState(false)
  const feed = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const name = firstName(state.names[state.role])
  const empty = turns.length === 0

  async function send(content: string, source: Turn['source'] = 'chat') {
    const question = content.trim()
    if (!question || busy || thinking) return ''
    const action: Action = { type: 'message', text: question, source, useOpenAI: state.openai }
    if (source === 'chat' && file) action.excerpt = file.text
    const previous = turns.at(-1)
    if (source === 'chat' && !file && state.openai && previous?.continuation) {
      action.previous = {
        question: previous.question,
        answer: previous.answer,
        context: previous.continuation,
      }
    }
    setThinking(true)
    const result = await run(action)
    setThinking(false)
    if (!result) {
      if (source === 'voice') throw new Error('Voice turn could not be saved.')
      return ''
    }
    const answer = result.reply || 'I could not prepare a reply. Please review your notes.'
    const latest = result.state.standups[0]
    const planId = latest?.plan?.id
    setTurns((items) => [
      ...items,
      {
        question,
        answer,
        source,
        noteId: result.noteId,
        planId,
        continuation: result.continuation,
      },
    ])
    if (source === 'chat') {
      setText('')
      setFile(undefined)
      setFileError('')
      requestAnimationFrame(() => input.current?.focus())
    }
    return answer
  }

  const voice = useVoice({
    owner: state.project + '/' + state.role,
    chatUsesOpenAI: state.openai,
    onTurn: (question) => send(question, 'voice'),
    open: state.realtime
      ? async (sdp) => {
          const response = await request({ type: 'call', sdp })
          if (!response.call) throw new Error('No call was created')
          return response.call
        }
      : undefined,
    end: state.realtime
      ? async (id) => {
          await request({ type: 'end', id })
        }
      : undefined,
  })

  useEffect(() => {
    if (!visible) {
      voice.stop()
      setConsent(false)
      setPreview(undefined)
    } else if (feed.current) feed.current.scrollTop = feed.current.scrollHeight
  }, [visible, turns.length, thinking])

  async function selectFile(file: File) {
    setFileError('')
    if (!/\.(txt|md|markdown)$/i.test(file.name) || file.size > 65536) {
      setFileError('Choose a Markdown or plain text file up to 64 KB.')
      return
    }
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (!text.trim() || text.includes('\0')) throw new Error()
      setPreview({ text, name: file.name })
    } catch {
      setFileError('This file needs to contain readable UTF-8 text.')
    }
  }

  const prompt = (question: string) => {
    setText(question)
    input.current?.focus()
  }
  const start = () => setConsent(true)
  const available = state.realtime || voice.localAvailable
  const hadCall = useRef(false)
  useEffect(() => {
    if (hadCall.current && !voice.active) void refresh()
    hadCall.current = voice.active
  }, [voice.active, refresh])
  const callStatus = {
    idle: 'Call',
    starting: 'Connecting…',
    listening: 'Listening',
    speaking: 'Speaking',
    muted: 'Microphone muted',
    thinking: 'Thinking…',
    error: 'Call ended',
  }[voice.state]

  return (
    <section className="assistant" hidden={!visible} aria-label="Chat">
      {empty && !voice.active ? (
        <div className="welcome">
          {visible && <Orb active={false} />}
          <h1>Hello, {name}.</h1>
          <p>What’s on your mind?</p>
          <button className="primary call" onClick={start} disabled={busy}>
            <Phone />
            {available ? 'Start a call' : 'Voice setup'}
          </button>
        </div>
      ) : (
        <>
          {voice.active && (
            <div className="call-session">
              <Orb active={!voice.muted} />
              <strong role="status">{callStatus}</strong>
              <div className="row">
                <button
                  className="secondary"
                  disabled={voice.state === 'starting'}
                  onClick={voice.toggleMute}
                >
                  {voice.muted ? (
                    <>
                      <Mic />
                      Unmute
                    </>
                  ) : (
                    <>
                      <MicOff />
                      Mute
                    </>
                  )}
                </button>
                <button className="primary danger" onClick={voice.stop}>
                  <PhoneOff />
                  End call
                </button>
              </div>
            </div>
          )}
          <div className="conversation" ref={feed} role="log" aria-label="Current conversation">
            {turns.map(({ question, answer, source, noteId, planId }, index) => {
              const expired = planId && !state.standups.some((run) => run.plan?.id === planId)
              const saved = noteId && state.notes.some((note) => note.id === noteId)
              return (
                <article key={index}>
                  <div className="question">
                    {source === 'voice' && <AudioLines />}
                    {question}
                  </div>
                  <div className="reply">
                    <img src="./mark.svg" alt="Mesiteia" width="25" />
                    <p>
                      {expired
                        ? 'The plan behind this reply changed. Ask again for a current answer.'
                        : answer}
                    </p>
                  </div>
                  {saved && (
                    <button className="plain receipt" onClick={() => go('notes')}>
                      <CheckCircle2 />
                      Saved to My notes <ArrowUpRight />
                    </button>
                  )}
                </article>
              )
            })}
            {thinking && (
              <p className="row muted">
                <LoaderCircle className="spin" />
                Thinking…
              </p>
            )}
          </div>
        </>
      )}

      <div className="chat-bottom">
        {voice.message && (
          <div className="voice-status" role="status">
            {voice.message}
            <button
              className="plain"
              onClick={() => {
                voice.stop()
                input.current?.focus()
              }}
            >
              Use chat
            </button>
          </div>
        )}
        {empty && !voice.active && (
          <div className="suggestions">
            <button onClick={() => prompt('What should I work on next?')}>
              <Route />
              Plan my day
            </button>
            <button onClick={() => prompt('What can I share?')}>
              <ShieldCheck />
              Check sharing
            </button>
            <button onClick={() => go('standup')}>
              <UsersRound />
              Open standup
            </button>
          </div>
        )}
        <form
          className="composer"
          onSubmit={(event) => {
            event.preventDefault()
            void send(text)
          }}
        >
          {fileError && (
            <small className="warning" role="alert">
              {fileError}
            </small>
          )}
          {file && (
            <div className="attachment">
              <button type="button" className="plain" onClick={() => setPreview(file)}>
                <FileText />
                {file.name}
              </button>
              <button
                type="button"
                className="icon"
                aria-label="Remove file"
                onClick={() => setFile(undefined)}
              >
                <X />
              </button>
            </div>
          )}
          <textarea
            aria-label="Message your assistant"
            ref={input}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={2000}
            rows={2}
            disabled={thinking}
            placeholder={
              state.openai ? 'Message your assistant…' : 'Ask a question or type “Remember …”'
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void send(text)
              }
            }}
          />
          <div className="composer-controls">
            <input
              type="file"
              ref={picker}
              hidden
              accept=".txt,.md,.markdown"
              onChange={(e) => {
                const picked = e.target.files?.[0]
                e.target.value = ''
                if (picked) void selectFile(picked)
              }}
            />
            <button
              type="button"
              className="icon"
              disabled={thinking}
              aria-label="Attach file"
              title="Attach Markdown or plain text"
              onClick={() => picker.current?.click()}
            >
              <Paperclip />
            </button>
            {text.length >= 1800 && <small className="muted">{text.length}/2000</small>}
            <div className="right">
              {!empty && !voice.active && (
                <button
                  type="button"
                  className="icon"
                  aria-label={available ? 'Start a call' : 'Voice setup'}
                  onClick={start}
                  disabled={busy}
                >
                  <Phone />
                </button>
              )}
              <button
                className="send icon"
                disabled={!text.trim() || busy}
                aria-label="Send message"
              >
                {thinking ? <LoaderCircle className="spin" /> : <ArrowUp />}
              </button>
            </div>
          </div>
        </form>
        <button className="privacy plain" onClick={privacy}>
          <LockKeyhole />
          {state.openai ? 'Chat uses OpenAI' : 'Rule-based chat'} · Notes stay private until you
          share
        </button>
      </div>

      {preview && visible && (
        <AttachmentDialog
          file={preview}
          close={() => setPreview(undefined)}
          attach={(f) => {
            setFile(f)
            setPreview(undefined)
            input.current?.focus()
          }}
        />
      )}
      {consent && visible && !available && (
        <Dialog title="Voice setup" close={() => setConsent(false)}>
          <p>
            Calls are unavailable in this browser. You can still chat, save notes and run a standup.
          </p>
          <p>
            For an on-device call, use a browser with English (US) speech recognition already
            installed. For live OpenAI calls, your workspace needs Realtime access and a funded
            allowance.
          </p>
          <footer>
            <button className="secondary" disabled>
              <Phone />
              Start a call
            </button>
            <button
              className="primary"
              onClick={() => {
                setConsent(false)
                requestAnimationFrame(() => input.current?.focus())
              }}
            >
              Use chat
            </button>
          </footer>
        </Dialog>
      )}
      {consent && visible && available && (
        <Dialog title="Start a voice call?" close={() => setConsent(false)}>
          <p>
            {state.realtime
              ? 'Your microphone streams audio to OpenAI. The assistant receives project context and can recall up to four recent private notes. The call uses the workspace’s paid allowance. You can mute or end it at any time.'
              : 'This call needs an installed English speech pack on this device. Your browser handles the microphone locally. You can mute or end the call at any time.'}
          </p>
          {!state.realtime && state.openai && <p>Transcribed messages go to OpenAI for replies.</p>}
          <p>
            Your assistant can save short private notes. Mesiteia does not keep audio recordings.
          </p>
          <footer>
            <button
              className="plain"
              onClick={() => {
                setConsent(false)
                input.current?.focus()
              }}
            >
              Use chat
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => {
                setConsent(false)
                void voice.start()
              }}
            >
              <Mic />
              Use microphone
            </button>
          </footer>
        </Dialog>
      )}
    </section>
  )
}
