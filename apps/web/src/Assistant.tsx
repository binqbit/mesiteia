import { useEffect, useId, useRef, useState } from 'react'
import {
  ArrowUp,
  ArrowUpRight,
  AudioLines,
  CheckCircle2,
  FileText,
  LoaderCircle,
  LockKeyhole,
  MessageCircle,
  Paperclip,
  Phone,
  Route,
  ShieldCheck,
  UsersRound,
  X,
} from 'lucide-react'
import {
  hosted,
  openCallTab,
  readControls,
  RefreshRequired,
  request,
  type RequestScope,
} from './api'
import { localReply } from '../../../libs/common/reply-language'
import type { LanguageState } from '../../../libs/common/language'
import type { Action } from '../../../libs/common/contract'
import { dateLabel, Dialog, firstName, type ScreenProps } from './ui'
import { CallPanel } from './CallPanel'
import { Orb } from './Orb'
import { useVoice } from './voice'
import { microphoneBlocked } from './voice/realtime'

type Attachment = { name: string; text: string }
type Turn = {
  question: string
  answer: string
  language?: string
  source: 'chat' | 'voice'
  noteId?: string
  planId?: string
  exchangeId?: string
}
export type CallMode = 'realtime' | 'device' | null
type AssistantProps = ScreenProps & {
  scope: RequestScope
  solo?: boolean
  cleared: number
  visible: boolean
  onCallChange: (mode: CallMode) => void
  privacy: () => void
  refresh: (refusal?: RefreshRequired) => Promise<void>
}

// Always read the current grant. A withdrawal can change a previous answer.
function agentReply(name: string, answer: string, language?: string) {
  const label =
    language === 'uk'
      ? 'Асистент ' + name
      : language === 'ru'
        ? 'Ассистент ' + name
        : name + '’s agent'
  return label + ' · ' + localReply(answer, language)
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

export function Assistant({
  scope,
  solo,
  cleared,
  visible,
  onCallChange,
  privacy,
  state,
  run,
  busy,
  go,
  refresh,
}: AssistantProps) {
  const [text, setText] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const previous = useRef<Extract<Action, { type: 'message' }>['previous']>()
  const [language, setLanguage] = useState<LanguageState>()
  const [thinking, setThinking] = useState(false)
  const [file, setFile] = useState<Attachment>()
  const [preview, setPreview] = useState<Attachment>()
  const [fileError, setFileError] = useState('')
  const [negotiating, setNegotiating] = useState(false)
  const [closing, setClosing] = useState(false)
  const [setup, setSetup] = useState(false)
  const [openingTab, setOpeningTab] = useState(false)
  const [tabError, setTabError] = useState(false)
  const pendingTab = useRef<AbortController>()
  const assistant = useRef<HTMLElement>(null)
  const callDetails = useId()
  const feed = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const name = firstName(state.names[state.role])
  const empty = turns.length === 0

  // Removing memory also drops the previous-turn payload. Preserve unsent drafts.
  useEffect(() => {
    if (cleared) {
      previous.current = undefined
      setTurns([])
      setLanguage(undefined)
    }
  }, [cleared])

  async function send(content: string, source: Turn['source'] = 'chat') {
    const question = content.trim()
    if (!question || busy || thinking) return { answer: '' }
    const action: Action = {
      type: 'message',
      text: question,
      source,
      useOpenAI: state.openai,
      ...(language && { language }),
    }
    if (source === 'chat' && file) action.excerpt = file.text
    if (source === 'chat' && !file && state.openai && previous.current)
      action.previous = previous.current
    setThinking(true)
    const result = await run(action)
    setThinking(false)
    if (!result) {
      if (source === 'voice') throw new Error('Voice turn could not be saved.')
      return { answer: '' }
    }
    if (result.language) setLanguage(result.language)
    const responseLanguage = result.language?.language
    const answer =
      result.reply ||
      localReply('I could not prepare a reply. Please review your notes.', responseLanguage)
    // A standalone language change is about delivery, not a new subject.
    if (!result.languageChangedOnly)
      previous.current =
        source === 'chat' && !file && !result.exchangeId && result.continuation
          ? {
              question,
              answer,
              ...(result.topic && { topic: result.topic }),
              context: result.continuation,
            }
          : undefined
    const latest = result.state.standups[0]
    const planId = latest?.plan?.id
    setTurns((items) => [
      ...items,
      {
        question,
        language: responseLanguage,
        answer: result.exchangeId ? '' : answer,
        exchangeId: result.exchangeId,
        source,
        noteId: result.noteId,
        planId,
      },
    ])
    if (source === 'chat') {
      setText('')
      setFile(undefined)
      setFileError('')
      requestAnimationFrame(() => input.current?.focus())
    }
    return { answer, language: result.language, spokenLanguage: result.spokenLanguage }
  }

  // Call commands bypass the ordinary chat/standup command queue.
  async function checkAccess<T>(operation: Promise<T>) {
    try {
      return await operation
    } catch (reason) {
      if (reason instanceof RefreshRequired) void refresh(reason)
      throw reason
    }
  }

  const voice = useVoice({
    owner: state.project + '/' + state.role,
    language,
    chatUsesOpenAI: state.openai,
    onTurn: (question) => send(question, 'voice'),
    controls: (id, after) => checkAccess(readControls(scope, id, after)),
    open: state.realtime
      ? async (sdp) => {
          setNegotiating(true)
          try {
            const response = await checkAccess(
              request(scope, {
                type: 'call',
                sdp,
                language: language?.tentative ? undefined : language?.language,
              }),
            )
            if (!response.call) throw new Error('No call was created')
            return response.call
          } finally {
            setNegotiating(false)
          }
        }
      : undefined,
    end: state.realtime
      ? async (id) => {
          setClosing(true)
          let refusal: RefreshRequired | undefined
          try {
            const response = await request(scope, { type: 'end', id })
            // A late hangup must not replace the language of a newer chat turn.
            if (response.language)
              setLanguage((current) => (current === language ? response.language : current))
          } catch (reason) {
            if (reason instanceof RefreshRequired) refusal = reason
            throw reason
          } finally {
            // A hold can keep voice disabled until the server settles this call.
            await refresh(refusal)
            setClosing(false)
          }
        }
      : undefined,
  })

  useEffect(() => {
    if (!visible) {
      voice.stop()
      setSetup(false)
      setPreview(undefined)
      setTabError(false)
    } else if (feed.current) feed.current.scrollTop = feed.current.scrollHeight
  }, [visible, turns.length, thinking])

  useEffect(() => () => pendingTab.current?.abort(), [visible])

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
  const available = state.realtime || voice.localAvailable
  const compact = empty || voice.active
  const welcome = empty && !voice.active
  const separateTab = hosted && state.realtime && microphoneBlocked()
  async function start() {
    if (!available) return setSetup(true)
    if (!separateTab) return voice.start()
    return startInTab()
  }
  async function startInTab() {
    if (pendingTab.current) return
    const opening = new AbortController()
    pendingTab.current = opening
    setOpeningTab(true)
    setTabError(false)
    try {
      await checkAccess(
        openCallTab(scope, language?.tentative ? undefined : language?.language, opening.signal),
      )
    } catch {
      if (!opening.signal.aborted) setTabError(true)
    } finally {
      setOpeningTab(false)
      pendingTab.current = undefined
    }
  }
  useEffect(() => {
    // On short screens the call may start from a scrolled-down composer.
    if (voice.active && assistant.current) assistant.current.scrollTop = 0
    onCallChange(voice.active ? (voice.realtime ? 'realtime' : 'device') : null)
    return () => onCallChange(null)
  }, [voice.active, voice.realtime, onCallChange])

  // An offer can still allocate a paid session after a local cancellation.
  const ending = closing || (!voice.active && negotiating)
  useEffect(() => {
    if (!voice.active || !voice.realtime) return
    // New notes and tasks can arrive while the caller stays in conversation.
    const timer = window.setInterval(() => void refresh(), state.mode === 'LIVE' ? 10000 : 4000)
    return () => window.clearInterval(timer)
  }, [voice.active, voice.realtime, refresh, state.mode])

  // The allowance can temporarily show no voice balance while the server
  // settles a call. Keep a single ending indicator in the original position.
  const showCall = available || ending
  const callLabel = ending
    ? 'Ending call…'
    : separateTab
      ? openingTab
        ? 'Opening tab…'
        : 'Call in a new tab'
      : available
        ? 'Start a call'
        : 'Voice setup'

  return (
    <section className="assistant" ref={assistant} hidden={!visible} aria-label="Chat">
      {welcome ? (
        <div className="welcome">
          {visible && <Orb active={false} />}
          <h1>{solo || state.privateOnly ? 'Hello.' : 'Hello, ' + name + '.'}</h1>
          <p>What’s on your mind?</p>
          <button
            key={showCall ? 'voice' : 'text'}
            className="primary call ready"
            aria-describedby={callDetails}
            onClick={available ? start : () => input.current?.focus()}
            disabled={busy || ending || openingTab}
          >
            {separateTab ? <ArrowUpRight /> : showCall ? <Phone /> : <MessageCircle />}
            {showCall ? callLabel : 'Write an update'}
          </button>
          <small className="call-info" id={callDetails}>
            {separateTab && (
              <>
                This Jira page blocks the microphone. Chat stays here.
                <br />
              </>
            )}
            {available && (
              <>
                {state.realtime
                  ? 'Audio goes to OpenAI · Private call summary · Workspace pays'
                  : state.openai
                    ? 'On-device audio · Text goes to OpenAI'
                    : 'On-device speech'}
                <br />
              </>
            )}
            {state.privateOnly
              ? 'Only you can access this notebook.'
              : 'Your team may see work updates for 48 hours.'}
          </small>
        </div>
      ) : (
        <>
          {voice.active ? (
            <CallPanel voice={voice} />
          ) : (
            <h1 className="visually-hidden">Chat with Mesiteia</h1>
          )}
          <div className="conversation" ref={feed} role="log" aria-label="Current conversation">
            {turns.map(
              ({ question, answer, source, noteId, planId, exchangeId, language: lang }, index) => {
                const expired = planId && !state.standups.some((run) => run.plan?.id === planId)
                const exchange =
                  exchangeId && state.exchanges?.find((entry) => entry.id === exchangeId)
                const saved = noteId && state.notes.find((note) => note.id === noteId)
                return (
                  <article key={index}>
                    <div className="question" dir="auto">
                      {source === 'voice' && <AudioLines />}
                      {question}
                    </div>
                    <div className="reply">
                      <img src="./mark.svg" alt="Mesiteia" width="25" />
                      <p lang={lang} dir="auto">
                        {exchangeId
                          ? exchange
                            ? agentReply(state.names[exchange.to], exchange.answer, lang)
                            : localReply('This agent reply is no longer available.', lang)
                          : expired
                            ? localReply(
                                'The plan behind this reply changed. Ask again for a current answer.',
                                lang,
                              )
                            : answer}
                      </p>
                    </div>
                    {saved && saved.automatic && saved.sharedUntil && (
                      <small className="shared-wording">
                        <strong>Shared automatically</strong> {saved.preview.join(' ')}
                        <span className="sharing-controls">
                          Until {dateLabel(saved.sharedUntil, true, state.timeZone)}
                          <button
                            className="plain"
                            disabled={busy}
                            onClick={() =>
                              run({ type: 'withdraw', id: saved.id }, 'Sharing withdrawn')
                            }
                          >
                            Withdraw sharing
                          </button>
                        </span>
                      </small>
                    )}
                    {saved && (
                      <button className="plain receipt" onClick={() => go('notes')}>
                        <CheckCircle2 />
                        Saved to My notes <ArrowUpRight />
                      </button>
                    )}
                  </article>
                )
              },
            )}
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
        {!voice.active && (voice.message || tabError) && (
          <div className="voice-status" role="status">
            <span>
              {tabError
                ? 'Could not open the call tab. Try again or keep chatting.'
                : voice.message}
            </span>
            {hosted && state.realtime && !separateTab && voice.state === 'error' && (
              <button
                className="plain"
                onClick={startInTab}
                disabled={busy || ending || openingTab}
              >
                <ArrowUpRight />
                {openingTab ? 'Opening tab…' : 'Call in a new tab'}
              </button>
            )}
            <button
              className="plain"
              onClick={() => {
                pendingTab.current?.abort()
                voice.stop()
                setTabError(false)
                input.current?.focus()
              }}
            >
              Use chat
            </button>
          </div>
        )}
        {welcome && !available && !state.privateOnly && (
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
          className={compact ? 'composer compact' : 'composer'}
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
            rows={compact ? 1 : 2}
            disabled={thinking}
            placeholder={state.openai ? 'Send a message…' : 'Try “Remember …”'}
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
              {(!empty || !showCall) && !voice.active && (
                <button
                  type="button"
                  className="icon"
                  title={
                    separateTab || !available
                      ? callLabel
                      : state.realtime
                        ? 'Audio goes to OpenAI · Private call summary · Workspace pays'
                        : 'Voice'
                  }
                  aria-label={callLabel}
                  onClick={start}
                  disabled={busy || ending || openingTab}
                >
                  {separateTab ? <ArrowUpRight /> : <Phone />}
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
          {state.openai ? 'Chat uses OpenAI' : 'Rule-based chat'}
          {(voice.active ? voice.realtime : state.realtime) && ' · Voice uses OpenAI'} · Privacy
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
      {setup && visible && !available && (
        <Dialog title="Voice setup" close={() => setSetup(false)}>
          <p>No voice service is ready. You can still chat and save notes.</p>
          <p>
            {state.voiceBudgetLow
              ? 'The remaining workspace allowance cannot cover another OpenAI call. End any active call or check the budget with the organizer.'
              : state.mode === 'DEMO'
                ? 'Set OPENAI_API_KEY in .env and restart npm run demo. Check that OPENAI_VOICE is not disabled.'
                : 'For live OpenAI calls, your workspace needs Realtime access and a funded allowance.'}
          </p>
          <p>
            For an on-device call, use a browser with speech recognition installed for one of your
            preferred languages.
          </p>
          <footer>
            <button
              className="primary"
              onClick={() => {
                setSetup(false)
                requestAnimationFrame(() => input.current?.focus())
              }}
            >
              Use chat
            </button>
          </footer>
        </Dialog>
      )}
    </section>
  )
}
