// Custom UI gets a small display projection and an opaque selection. Actor,
// installation and assignee IDs always come from the hosted resolver.
export interface JiraChoice {
  key: string
  summary: string
  status: string
  // Only the resolver can mark an open task with checked links as a backup.
  backupEligible?: true
}

export interface JiraPair {
  search: JiraChoice
  adapter: JiraChoice
  role: 'maya' | 'sam'
  solo?: true
  ticket: string
}

export interface JiraSelection {
  ticket: string
  shortcut?: string
}

export type JiraPicker =
  | { mode: 'fixed' }
  | { mode: 'configured' }
  | { mode: 'unavailable'; focused?: true; privateAvailable?: true }
  // Only the issue action can resolve a unique team handoff directly.
  | { mode: 'direct'; ticket: string }
  | {
      mode: 'select'
      privateAvailable?: true
      focused?: true
      issues: JiraChoice[]
      pairs: JiraPair[]
      more: boolean
    }
