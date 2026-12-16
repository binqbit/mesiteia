import { storedText } from '../../../libs/database/text'
import { z } from 'zod'
import {
  colleagueRequest,
  type ColleagueRequest,
} from '../../../libs/common/colleagues'

// Keep the model's parameter descriptions and local parser in sync. Validate
// the relationships between fields again before invoking a privileged handler.
const volume = z.strictObject({
  action: z.enum(['quieter', 'louder', 'show', 'set']),
  percent: z.int().min(0).max(100).optional(),
})
const control = z.strictObject({
  action: z.enum(['quiet', 'resume', 'end']),
})
const task = z.strictObject({
  action: z.enum(['accept', 'update', 'cancel', 'status']),
  kind: z.enum(['analysis', 'web']).optional(),
  id: z.uuid().optional(),
  version: z.int().positive().optional(),
  text: storedText.max(600).optional(),
  query: z
    .string()
    .trim()
    .min(1)
    .max(180)
    .regex(/^[^\r\n]+$/)
    .optional(),
})

function validTask(args: z.infer<typeof task>) {
  const { action, id, version, kind, text, query } = args
  if (action === 'status') return !version && !text && !kind && !query
  if (action === 'cancel') return !!id && !!version && !text && !kind && !query
  if (!text || !kind || (kind === 'web') !== !!query) return false
  return action === 'accept' ? !id && !version : !!id && !!version
}

const schemas = {
  note: z.strictObject({ text: storedText.max(500) }),
  recall: z.strictObject({
    query: z.string().trim().min(1).max(160).optional(),
  }),
  calendar: z.strictObject({
    day: z.iso
      .date()
      .refine((day) => day >= '1900-01-01' && day < '9999-01-01'),
  }),
  colleague: colleagueRequest,
  web_search: z.strictObject({ query: task.shape.query.unwrap() }),
  task: task.refine(validTask),
  volume: volume.refine(
    (args) => (args.action === 'set') === (args.percent !== undefined),
  ),
  control,
  wait_for_user: z.strictObject({}),
}

// Keep one authorization and persistence path for all delegated searches.
const lookup = schemas.web_search
  .transform<z.input<typeof task>>(({ query }) => ({
    action: 'accept',
    kind: 'web',
    text: query,
    query,
  }))
  .pipe(schemas.task)

export type VoiceToolName = Exclude<
  keyof typeof schemas,
  'wait_for_user' | 'web_search'
>
export type VoiceToolArgs = Partial<ColleagueRequest> & {
  day?: string
  text?: string
  query?: string
  id?: string
  version?: number
  kind?: z.infer<typeof task>['kind']
  percent?: number
  action?: z.infer<typeof task | typeof volume | typeof control>['action']
}

const descriptions = {
  note: 'Save a concise note on explicit request. Preserve any privacy restriction. Only eligible work effects may be shared automatically.',
  calendar:
    'Read the owner’s saved summaries for a past or current local day and its periods. Use YYYY-MM-DD, years 1900 through 9998.',
  colleague:
    'On explicit request, address a named project assistant with one work question (ask) or signal that the caller took on a task (accepted). Use only a recipient name from the roster, intent and topic. Never include free text.',
  recall:
    'Get private notes relevant to a short topic query, or the most recent notes without a query.',
  volume:
    'Adjust the assistant playback level or show the slider. Send percent only for set, as an integer from 0 to 100.',
  control:
    'Use quiet to keep listening silently, resume to end quiet mode and end only to hang up this call. Never use to cancel work.',
  web_search:
    'First choice for a new public lookup. Submit one short standalone search query, excluding personal or workspace data. Check the task result before citing findings.',
  task: 'Use web_search for simple lookups. Use status with an optional id to inspect work. Accept or update a concise task with kind and text. For web only, include a standalone public query on both accept and update. Update and cancel require an exact id and version from current tasks. Cancel takes no other fields.',
  wait_for_user:
    'Wait without speaking for incidental sound, a simple acknowledgement, an unfinished thought or a request to stop speaking and let the caller finish.',
}

export const tools = Object.entries(schemas).map(([name, schema]) => {
  const parameters = z.toJSONSchema(schema, { target: 'draft-7' })
  delete parameters.$schema
  return {
    type: 'function',
    name,
    description: descriptions[name as keyof typeof schemas],
    parameters,
  }
})

const functionItem = z.object({
  type: z.literal('function_call'),
  status: z.literal('completed'),
  name: z.keyof(z.object(schemas)),
  call_id: z.string().min(1).max(150),
  arguments: z.string().max(3000),
})

export function readTool(item: unknown) {
  const { name, call_id, arguments: raw } = functionItem.parse(item)
  const parser = name === 'web_search' ? lookup : schemas[name]
  const result = parser.safeParse(JSON.parse(raw))
  // Never forward caller-supplied identity, scope or other unauthorized fields.
  if (
    !result.success &&
    result.error.issues.some((x) => x.code === 'unrecognized_keys')
  )
    throw new Error('Unexpected tool field.')
  return {
    name: name === 'web_search' ? ('task' as const) : name,
    call_id,
    args: result.data,
  }
}

// Quiet listening and short overlapping sounds may only be classified. No
// audio or mutation may slip through this turn even if a prompt is ignored.
const decision = z.strictObject({
  action: z.enum(['wait', 'yield', 'quiet', 'resume', 'answer', 'end']),
})
export function listenOnly(quiet: boolean) {
  const actions = quiet
    ? ['wait', 'resume', 'end']
    : decision.shape.action.options
  return {
    output_modalities: ['text'],
    tool_choice: { type: 'function', name: 'listen' },
    tools: [
      {
        type: 'function',
        name: 'listen',
        parameters: {
          type: 'object',
          properties: { action: { type: 'string', enum: actions } },
          required: ['action'],
          additionalProperties: false,
        },
        description: quiet
          ? 'Keep listening. Use wait unless the owner explicitly asks to resume conversation or end the call.'
          : 'The owner spoke briefly over a reply. Choose wait for acknowledgement, echo or noise, yield for stop speaking, quiet for silent listening, end to hang up, answer for a genuine new question or correction. Use context, never keywords alone.',
      },
    ],
  }
}

export function readDecision(item: unknown, quiet: boolean) {
  const { call_id, arguments: raw } = functionItem
    .extend({ name: z.literal('listen') })
    .parse(item)
  const { action } = decision.parse(JSON.parse(raw))
  return {
    call_id,
    action: quiet && action !== 'resume' && action !== 'end' ? 'wait' : action,
  }
}
