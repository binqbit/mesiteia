import { isVoiceControl, type VoiceControl } from '../../../libs/common/voice'
import type { Role } from '../../../libs/common/contract'

// Only control intents cross this boundary. The browser never receives
// provider credentials or authority to send Realtime protocol messages.
export class CallControls {
  private readonly calls = new Map<
    string,
    { space: string; role: Role; events: VoiceControl[] }
  >()

  open(space: string, role: Role, id: string) {
    this.calls.set(id, { space, role, events: [] })
  }

  enqueue(id: string, action?: string, percent?: number) {
    const call = this.calls.get(id)
    if (!call) return { error: 'This call is no longer active.' }
    const event = { seq: call.events.length + 1, action, percent }
    if (!isVoiceControl(event)) return { error: 'Unsupported call control.' }
    call.events.push(event)
    return { requested: true }
  }

  read(space: string, role: Role, id: string, after: number) {
    const call = this.calls.get(id)
    if (!call || call.space !== space || call.role !== role) return []
    return call.events.slice(after)
  }

  close(id: string) {
    this.calls.delete(id)
  }
}
