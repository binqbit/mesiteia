import { isIP } from 'node:net'

const localId = 'ari:cloud:ecosystem::app/12345678-1234-4123-8123-123456789012'
const appAri =
  /^ari:cloud:ecosystem::app\/[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const reservedHost =
  /(^|\.)(localhost|localdomain|local|internal|lan|home|arpa|test|invalid|example|example\.(com|net|org))$/

// Offline checks catch common setup errors. DNS, TLS and registration need a live check.
function isPublicOrigin(value: string) {
  const url = URL.parse(value)
  if (!url || url.protocol !== 'https:' || url.origin !== value) return false
  const host = url.hostname
  if (isIP(host) || reservedHost.test(host) || host.length > 253) return false
  const labels = host.split('.')
  return (
    labels.length > 1 &&
    labels.every((part) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(part))
  )
}

export function manifestEnvironment(
  env: NodeJS.ProcessEnv,
  production: boolean,
) {
  const id = env.FORGE_APP_ID
  const origin = env.MESITEIA_API_ORIGIN
  if (production) {
    if (!id || id === localId || !appAri.test(id)) {
      throw Error(
        'Set FORGE_APP_ID to the full ARI of the registered Forge app.',
      )
    }
    if (!origin || !isPublicOrigin(origin)) {
      throw Error(
        'Set MESITEIA_API_ORIGIN to a public HTTPS origin without credentials, path or trailing slash.',
      )
    }
  }
  return {
    FORGE_APP_ID: id || localId,
    MESITEIA_API_ORIGIN: origin || 'https://example.invalid',
  }
}

// The invocation token identifies an environment of this exact app. Detect
// accidental cross-environment configuration before reporting a healthy API.
export function validateEnvironmentId(app: string, value?: string) {
  const prefix = app.replace('::app/', '::environment/') + '/'
  if (
    !value?.startsWith(prefix) ||
    !appAri.test('ari:cloud:ecosystem::app/' + value.slice(prefix.length))
  )
    throw Error(
      'FORGE_ENVIRONMENT_ID must be a full environment ARI for FORGE_APP_ID.',
    )
}

// Forge Remote's claim table uses environment/<env>. Its JWT example uses
// environment/<app>/<env>. Keep configuration fully qualified and accept
// only the two exact spellings of that environment for the verified app.
export function matchesEnvironment(
  app: string,
  expected: string,
  actual: string,
) {
  if (actual === expected) return true
  const prefix = app.replace('::app/', '::environment/') + '/'
  if (!appAri.test(app) || !expected.startsWith(prefix)) return false
  const id = expected.slice(prefix.length)
  return (
    appAri.test('ari:cloud:ecosystem::app/' + id) &&
    actual === 'ari:cloud:ecosystem::environment/' + id
  )
}
