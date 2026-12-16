import {
  manifestEnvironment,
  validateEnvironmentId,
} from '../../libs/common/forge-environment.mjs'
import { readBridgeKey, readJiraBinding } from '../../libs/common/jira'

export function validateLiveSettings(env: NodeJS.ProcessEnv) {
  const { FORGE_APP_ID } = manifestEnvironment(env, true)
  validateEnvironmentId(FORGE_APP_ID, env.FORGE_ENVIRONMENT_ID)
  try {
    readBridgeKey(env.FORGE_BRIDGE_SIGNING_KEY ?? '')
  } catch {
    throw Error(
      'FORGE_BRIDGE_SIGNING_KEY must encode 32 bytes as standard base64.',
    )
  }
  if (env.MESITEIA_JIRA_BINDING !== 'discover') {
    try {
      readJiraBinding(env.MESITEIA_JIRA_BINDING ?? '')
    } catch {
      throw Error(
        'MESITEIA_JIRA_BINDING must be discover or a valid fixed Jira binding.',
      )
    }
  }
}
