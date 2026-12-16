// Only the summary survives a call. No raw speech or turn text is stored.
export interface ConversationPreview {
  id: string
  updatedAt: string
  title: string
  status: 'summarizing' | 'ready' | 'failed'
}

export interface Conversation extends ConversationPreview {
  summary?: string
}
