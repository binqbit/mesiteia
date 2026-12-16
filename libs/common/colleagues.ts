import { z } from 'zod'
import type { Role } from './contract'

// No free-form message, sender, workspace or evidence can cross this boundary.
export const colleagueRequest = z.strictObject({
  recipient: z
    .string()
    .trim()
    .min(1)
    .max(256)
    .regex(/^[^\r\n\0]+$/u),
  intent: z.enum(['ask', 'accepted']),
  topic: z.enum([
    'status',
    'format',
    'cursor',
    'staging',
    'adapter',
    'availability',
    'blockers',
  ]),
})
export type ColleagueRequest = z.infer<typeof colleagueRequest>
export type ColleagueTopic = ColleagueRequest['topic']

export { questions, acknowledgements } from './topics'

export interface Exchange extends Pick<ColleagueRequest, 'intent' | 'topic'> {
  id: string
  from: Role
  to: Role
  createdAt: string
  validUntil: string
  question: string
  answer: string
  followUp?: string
}
