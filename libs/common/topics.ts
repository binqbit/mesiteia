import type { ColleagueTopic } from './colleagues'

export const questions: Record<ColleagueTopic, string> = {
  status: 'What is the latest update on the linked work?',
  format: 'Is the search response format settled?',
  cursor: 'Can the adapter rely on the pagination cursor?',
  staging: 'Has the staging check been completed?',
  adapter: 'Can work on the adapter start with sample responses?',
  availability: 'Are there any dates we should plan around?',
  blockers: 'Is anything blocking the handoff?',
}

export const acknowledgements: Partial<Record<ColleagueTopic, string>> = {
  status: 'I accepted the task.',
  staging: 'I took on the staging check.',
  adapter: 'I took on the adapter task.',
  cursor: 'I took on the pagination task.',
  format: 'I took on the response format task.',
}
