import type { Viewer } from '../../../libs/assistant/standup'

export function boardContext(viewer: Viewer) {
  return {
    owner: viewer.names[viewer.role].trim().split(/\s+/)[0],
    board: viewer.issues.map(({ key, status, summary }) => ({
      key,
      status,
      summary: summary.slice(0, 220),
    })),
  }
}
