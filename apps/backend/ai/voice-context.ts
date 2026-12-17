import { personalContext, workingMemory } from '../../../libs/assistant/context'
import { view } from '../../../libs/assistant/workspace'
import { Refusal } from '../../../libs/assistant/workspace'
import type { Space, Viewer } from '../../../libs/assistant/standup'
import {
  recentContext,
  recallSummaries,
} from '../../../libs/database/summaries'
import type { Query } from '../../../libs/database/store'
import type { VoiceTask } from '../../../libs/common/tasks'
import { copiedPrivateText } from '../../../libs/jobs/task-agent'
import { changeTask, listTasks } from '../../../libs/jobs/tasks'
import type { VoiceToolArgs } from '../voice'
import { boardContext } from './context'
import type { Allocation } from './budget'

function compact(task: VoiceTask) {
  return {
    id: task.id,
    version: task.version,
    kind: task.kind,
    status: task.status,
    brief: task.brief.slice(0, 120),
    progress: task.progress?.slice(0, 120),
    result: task.result?.slice(0, 240),
    ...(task.error && { error: task.error.slice(0, 100) }),
  }
}

export function taskSnapshot(tasks: VoiceTask[]) {
  const open = tasks.filter((t) =>
    ['accepted', 'planning', 'running'].includes(t.status),
  )
  const recent = tasks.filter((t) => !open.includes(t))
  return [...open, ...recent].slice(0, 5).map(compact)
}

// Keep the call preamble small. Full task details, matched summaries and notes
// are retrieved only by a scoped tool when they matter for this conversation.
export async function callContext(
  q: Query,
  space: string,
  v: Viewer,
  s: Space,
) {
  const tasks = await listTasks(q, space, v.role)
  const history = await recentContext(q, space, v.role)
  const notes = s.notes[v.role]
  const now = Date.now()
  const state = view(s, v, now)
  const calendar = workingMemory(
    await personalContext(q, space, s, state, now),
    state,
  )
  const data = {
    calendar,
    colleagues: Object.entries(v.names)
      .filter(([role]) => role !== v.role)
      .map(([, name]) => name.slice(0, 75)),
    ...boardContext(v),
    now: new Date().toISOString(),
    notes: { count: notes.length, latest: notes[0]?.updatedAt },
    previousCalls: history,
    tasks: taskSnapshot(tasks),
  }
  while (JSON.stringify(data).length > 4500) {
    if (data.tasks.length > 1) data.tasks.pop()
    else if (data.previousCalls.length) data.previousCalls.pop()
    else if (data.board.length) data.board.pop()
    else if (data.calendar.messages?.length) data.calendar.messages.pop()
    else if (data.colleagues.length > 1) data.colleagues.pop()
    else if (data.calendar.personal?.length) data.calendar.personal.pop()
    else if (data.calendar.preferences.length) data.calendar.preferences.pop()
    else if (data.tasks.length) data.tasks.pop()
    else if (data.calendar.morning) data.calendar.morning = undefined
    else throw new Refusal('The current context is too large.')
  }
  return {
    context: JSON.stringify(data),
    tasks,
    teamContext: !!(calendar.morning || calendar.messages?.length),
    privateExcerpts: [
      JSON.stringify(calendar),
      ...data.previousCalls.flatMap((call) => [call.topic, call.context]),
    ],
  }
}

export async function recall(
  q: Query,
  space: string,
  v: Viewer,
  s: Space,
  query?: string,
) {
  const words = query?.toLowerCase().split(/\s+/).filter(Boolean) ?? []
  const notes = s.notes[v.role]
    .map((note, index) => {
      const lower = note.text.toLowerCase()
      return {
        note,
        index,
        score: words.filter((word) => lower.includes(word)).length,
      }
    })
    .filter((entry) => !words.length || entry.score)
    .sort((a, b) => b.score - a.score || a.index - b.index)
  return {
    privateNotes: notes.slice(0, 4).map(({ note }) => ({
      at: note.updatedAt,
      text: note.text.slice(0, 300),
    })),
    previousCalls: await recallSummaries(q, space, v.role, query),
  }
}

function checkPublicQuery(
  query: string,
  viewer: Viewer,
  privateExcerpts: string[],
) {
  const norm = (value: string) =>
    value
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
  const words = ' ' + norm(query) + ' '
  const privateTerms = [
    viewer.project,
    ...Object.values(viewer.names).flatMap((n) => n.split(/\s+/)),
    ...viewer.issues.flatMap((i) => [i.key, i.summary]),
  ]
  if (
    copiedPrivateText(query, privateExcerpts) ||
    privateTerms.some(
      (term) => norm(term) && words.includes(' ' + norm(term) + ' '),
    )
  )
    throw new Refusal(
      'Use a general public topic without private details, names or project information.',
    )
}

export async function voiceTask(
  q: Query,
  allocation: Allocation,
  v: Viewer,
  args: VoiceToolArgs,
  operationId: string,
  privateExcerpts: string[],
) {
  const { space, owner } = allocation
  const { action, id, version, text, kind, query } = args
  if (action === 'status') {
    const tasks = await listTasks(q, space, v.role)
    if (!id) return { tasks: taskSnapshot(tasks) }
    const task = tasks.find((t) => t.id === id)
    if (!task) return { error: 'Task not found.' }
    return {
      ...compact(task),
      brief: task.brief,
      query: task.query,
      result: task.result,
    }
  }
  if (query || action === 'update') {
    const tasks = await listTasks(q, space, v.role)
    if (action === 'update' && tasks.find((t) => t.id === id)?.kind !== kind)
      throw new Refusal('Check the task kind before updating it.')
    if (query) {
      const analysis = tasks
        .filter((t) => t.kind === 'analysis')
        .flatMap((t) => [t.brief, t.result ?? ''])
      checkPublicQuery(query, v, [...privateExcerpts, ...analysis])
    }
  }
  const task = await changeTask(
    q,
    space,
    v.role,
    owner,
    operationId,
    action === 'accept' && text && kind
      ? { action, kind, brief: text, query }
      : action === 'update' && id && version && text
        ? { action, id, version, brief: text, query }
        : action === 'cancel' && id && version
          ? { action, id, version }
          : invalidTask(),
  )
  return compact(task)
}

function invalidTask(): never {
  throw new Refusal('Check the requested task and its current version.')
}
