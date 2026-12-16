import { randomBytes } from 'node:crypto'
import { chmodSync, chownSync, existsSync, readFileSync, writeFileSync } from 'node:fs'

// The pinned Debian images use postgres UID/GID 999 and node UID 1000.
for (const [role, uid] of [['admin', 999], ['client', 1000]]) {
  const path = '/run/mesiteia/' + role + '/password'
  if (!existsSync(path)) {
    if (existsSync('/var/lib/postgresql/18/docker/PG_VERSION')) {
      throw new Error('Restore missing database credentials before restarting this workspace.')
    }
    writeFileSync(path, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' })
  }
  if (!/^[0-9a-f]{64}$/.test(readFileSync(path, 'utf8'))) {
    throw new Error('Invalid database credentials. Restore this workspace from backup.')
  }
  chownSync(path, uid, 999)
  chmodSync(path, 0o440)
}

// A checkout with umask 0077 makes a direct bind mount unreadable by postgres.
// Only stage the bootstrap SQL. Passwords stay on their own protected volumes.
const sql = '/database-init/01-runtime.sql'
writeFileSync(sql, readFileSync('/init-db.sql'), { mode: 0o600 })
chownSync(sql, 999, 999)
chmodSync(sql, 0o400)
