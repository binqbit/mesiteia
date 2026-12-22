import { storedText } from '../../libs/database/text'
import { languageName } from '../../libs/assistant/language'
import { colleagueRequest } from '../../libs/common/colleagues'
import { z } from 'zod'
import type { Action } from '../../libs/common/contract'
import { Refusal } from '../../libs/assistant/workspace'

const id = z.uuid(),
  text = storedText.max(2000)
const requestId = z.uuid()
const code = z
  .string()
  .regex(/^[a-z]{2}$/)
  .refine((value) => !!languageName(value))
// The client carries only the transient language signal for its current chat.
// A hint controls wording only and cannot contain instructions or speech.
const language = z.strictObject({
  language: code.optional(),
  tentative: z.boolean().optional(),
  candidate: z
    .strictObject({
      language: code,
      turns: z.int().min(1).max(2),
      words: z.int().min(3).max(2000),
    })
    .optional(),
})
export function parseVoiceLink(input: unknown) {
  const result = z.strictObject({ language: code.optional() }).safeParse(input)
  if (!result.success) throw new Refusal('Invalid voice link request.')
  return result.data
}
export function parseControlRead(input: unknown) {
  const result = z
    .strictObject({ id, after: z.int().nonnegative() })
    .safeParse(input)
  if (!result.success) throw new Refusal('Invalid call controls request.')
  return result.data
}
const command = z.discriminatedUnion('type', [
  z.strictObject({
    requestId,
    type: z.literal('context'),
    day: z.iso
      .date()
      .refine((day) => day >= '1900-01-01' && day < '9999-01-01'),
  }),
  z.strictObject({
    requestId,
    type: z.literal('timeZone'),
    timeZone: z
      .string()
      .min(1)
      .max(80)
      .refine((zone) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: zone })
          return true
        } catch {
          return false
        }
      }),
  }),
  z.strictObject({ requestId, type: z.literal('forgetPersonal'), id }),
  z.strictObject({ requestId, type: z.literal('forgetChat'), id }),
  z.strictObject({
    requestId,
    type: z.literal('colleague'),
    request: colleagueRequest,
  }),
  z.strictObject({
    requestId,
    type: z.literal('message'),
    language: language.optional(),
    useOpenAI: z.boolean().optional(),
    previous: z
      .strictObject({
        question: text,
        answer: text,
        context: z.hash('sha256'),
        topic: storedText.max(400).optional(),
      })
      .optional(),
    text,
    excerpt: z.string().max(8000).optional(),
    source: z.enum(['chat', 'voice']).optional(),
  }),
  z.strictObject({
    requestId,
    type: z.literal('save'),
    text,
    id: id.optional(),
  }),
  z.strictObject({
    requestId,
    type: z.literal('cancelTask'),
    id,
    version: z.int().positive(),
  }),
  z.strictObject({
    requestId,
    type: z.literal('forgetTask'),
    id,
    version: z.int().positive(),
  }),
  z.strictObject({ requestId, type: z.literal('readConversation'), id }),
  z.strictObject({ requestId, type: z.literal('deleteConversation'), id }),
  z.strictObject({ requestId, type: z.literal('history'), before: id }),
  z.strictObject({ requestId, type: z.literal('forget'), id }),
  z.strictObject({ requestId, type: z.literal('withdraw'), id }),
  z.strictObject({
    requestId,
    type: z.literal('share'),
    id,
    hours: z.literal([1, 8, 24]),
  }),
  z.strictObject({ requestId, type: z.literal('standup') }),
  z.strictObject({
    requestId,
    type: z.literal('decision'),
    planId: z.hash('sha256'),
    id,
    decision: z.enum(['accepted', 'declined']),
  }),
  z.strictObject({
    requestId,
    type: z.literal('schedule'),
    enabled: z.boolean(),
  }),
  z.strictObject({
    requestId,
    type: z.literal('switch'),
    role: z.union([z.enum(['maya', 'sam']), z.literal('member-1')]),
  }),
  z.strictObject({ requestId, type: z.literal('reset') }),
  z.strictObject({
    requestId,
    type: z.literal('check'),
    check: z.enum(['pending', 'wrong-build', 'passed']),
  }),
  z.strictObject({
    requestId,
    type: z.literal('call'),
    language: code.optional(),
    sdp: z.string().min(1).max(80000),
  }),
  z.strictObject({
    requestId,
    type: z.literal('end'),
    id: z.string().min(1).max(200),
  }),
])
export function parseCommand(input: unknown): Action & { requestId: string } {
  const result = command.safeParse(input)
  if (!result.success)
    throw new Refusal('Invalid command. Check the fields and try again.')
  return result.data
}
