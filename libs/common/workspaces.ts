// Local practice workspaces. Forge gets its project from the verified Jira installation.
export const demoWorkspaces = [
  { id: 'alder', label: 'Alder', prefix: 'ALD' },
  { id: 'birch', label: 'Birch', prefix: 'BIR' },
] as const

export type DemoWorkspace = (typeof demoWorkspaces)[number]['id']
export type DemoSession = { workspace: DemoWorkspace | null }
