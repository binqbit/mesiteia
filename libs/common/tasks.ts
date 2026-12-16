// These are private owner views. Provider IDs, task authors and billing principals
// are resolved by the server and never accepted through the voice tool.
export type TaskStatus =
  | 'accepted'
  | 'planning'
  | 'running'
  | 'waiting'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'unknown'

export interface VoiceTask {
  id: string
  version: number
  kind: 'analysis' | 'web'
  brief: string
  query?: string
  status: TaskStatus
  createdAt: string
  updatedAt: string
  progress?: string
  result?: string
  error?: string
  sources?: { title: string; url: string }[]
}

export type TaskChange =
  | { action: 'accept'; kind: VoiceTask['kind']; brief: string; query?: string }
  | {
      action: 'update'
      id: string
      version: number
      brief: string
      query?: string
    }
  | { action: 'cancel'; id: string; version: number }
