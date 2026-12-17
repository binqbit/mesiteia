import type { Query } from './store'
import type { Note, Role } from '../common/contract'
import type { PersonalMemory } from '../common/context'
import type { Space } from '../assistant/standup'
import { projectOnly } from '../assistant/privacy'

export async function migratePersonal(q: Query) {
  await q(`CREATE TABLE IF NOT EXISTS personal_memory (
    id uuid PRIMARY KEY, owner text NOT NULL, space text NOT NULL REFERENCES spaces(id),
    role text NOT NULL, created bigint NOT NULL, detail text NOT NULL, expires bigint
  )`)
  await q(
    'CREATE INDEX IF NOT EXISTS personal_recent ON personal_memory(owner,created DESC,id DESC)',
  )
  await q(
    'CREATE INDEX IF NOT EXISTS personal_source ON personal_memory(space,role)',
  )
}

// A personal note can travel with its owner. Team wording never comes from
// this store. Carry only the preference clause or a bounded availability fact.
export function personalDetail(note: Note) {
  const text = note.text.trim()
  if (note.projectOnly || projectOnly(text) || text.includes('?')) return
  const preference = text
    .split(/[.!?;\n]+\s*/u)
    .find((part) =>
      /^(?:I (?:prefer|usually|always|like to|work best|focus best|tend to) |my (?:work(?:ing)? hours|preferred |routine |name )|call me |the (?:user|owner|developer) (?:prefers|usually|works best) |(?:я )?(?:віддаю перевагу|зазвичай|мені зручно|мені подобається|називай мене|мої робочі години|предпочитаю|обычно|мне удобно|называй меня) )/iu.test(
        part,
      ),
    )
  if (
    preference &&
    preference.length <= 280 &&
    // Only carry a single preference. A reason, second clause or embedded
    // commitment may include details intended solely for this project.
    !/[,():\p{Pd}]|\b(?:and|but|because|since|while|due to|except|when|until|unless|if|away|leave|unavailable|vacation|blocked|off)\b|(?:^| )(?:і|та|але|бо|через|коли|якщо|тому що|и|но|потому что|когда|если)(?: |$)/iu.test(
      preference,
    ) &&
    !/(?:https?:|@|\b[A-Z][A-Z0-9_]+-\d+\b|\b(?:project|jira|client|password|token|secret|key|contract|account|customer)\b|про[єе]кт|замовник|клієнт|клиент|парол|ключ|токен|sk-)/iu.test(
      preference,
    )
  )
    return { detail: preference.trim() }
  const unavailable = note.preview.find((x) =>
    /^Unavailable on (?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\.$/.test(
      x,
    ),
  )
  if (
    unavailable &&
    /^(?:I (?:am|will be|have)|I'm |I’ll be |I cannot |I can’t |Unavailable on |я |у мене |буду |мене |не зможу )/iu.test(
      text,
    )
  )
    return {
      detail: unavailable,
      expires: Date.parse(note.updatedAt) + 7 * 86400000,
    }
}

// Sync while the source workspace is locked, before its new version is written.
// Only *new* immutable note IDs qualify. Removing a memory from another project
// cannot be undone by a later unrelated write to its source.
export async function syncPersonal(q: Query, space: string, s: Space) {
  const [old] = await q<{ ids: Partial<Record<Role, string[]>> }>(
    `SELECT jsonb_object_agg(member.key, ARRAY(
       SELECT n->>'id' FROM jsonb_array_elements(member.value) n
     )) AS ids FROM spaces, jsonb_each(data->'notes') member WHERE id=$1`,
    [space],
  )
  for (const role of Object.keys(s.siteOwners ?? {}) as Role[]) {
    const owner = s.siteOwners?.[role]
    if (!owner) continue
    const notes = s.notes[role]
    const ids = new Set(notes.map((n) => n.id))
    const previous = new Set(old.ids[role])
    if ([...previous].some((id) => !ids.has(id)))
      await q(
        'DELETE FROM personal_memory WHERE space=$1 AND role=$2 AND NOT (id = ANY($3::uuid[]))',
        [space, role, [...ids]],
      )
    for (const note of notes) {
      if (previous.has(note.id)) continue
      const item = personalDetail(note)
      if (!item) continue
      await q(
        `INSERT INTO personal_memory (id,owner,space,role,created,detail,expires)
        VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          note.id,
          owner,
          space,
          role,
          Date.parse(note.updatedAt),
          item.detail,
          item.expires ?? null,
        ],
      )
      await q(
        `DELETE FROM personal_memory WHERE owner=$1 AND id IN (
        SELECT id FROM personal_memory WHERE owner=$1 ORDER BY created DESC,id DESC OFFSET 32
      )`,
        [owner],
      )
    }
  }
}

export async function personalMemories(
  q: Query,
  owner: string,
  at: number,
): Promise<PersonalMemory[]> {
  const rows = await q<{ id: string; detail: string; expires: string | null }>(
    `SELECT id,detail,expires FROM personal_memory WHERE owner=$1 AND (expires IS NULL OR expires>$2)
    ORDER BY created DESC,id DESC LIMIT 32`,
    [owner, at],
  )
  return rows.map(({ id, detail, expires }) => ({
    id,
    detail,
    ...(expires && { until: new Date(Number(expires)).toISOString() }),
  }))
}

export async function forgetPersonal(q: Query, owner: string, id: string) {
  const removed = await q(
    'DELETE FROM personal_memory WHERE owner=$1 AND id=$2 RETURNING id',
    [owner, id],
  )
  return !!removed.length
}
