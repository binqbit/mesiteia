// Transient dialogue metadata. Never include transcripts or notebook content.
export interface LanguageState {
  language?: string
  tentative?: boolean
  candidate?: { language: string; turns: number; words: number }
}
