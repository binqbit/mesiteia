import api, {
  getAppContext,
  invokeRemote,
  route,
  NeedsAuthenticationError,
} from '@forge/api'
import Resolver from '@forge/resolver'
import { discoverWork } from './picker'
import { forgePath, readJiraBinding } from '../../../libs/common/jira'
import { readRemoteResponse, signCommand } from './bridge'

function identity(context: Record<string, unknown>) {
  const { accountId, cloudId, actorAccountId } = context
  if (
    typeof accountId !== 'string' ||
    !accountId ||
    typeof cloudId !== 'string' ||
    !cloudId ||
    actorAccountId !== undefined
  )
    throw new Error('Sign in with your own Jira account.')
  return {
    installationId: getAppContext().installationAri.toString(),
    cloudId,
    actor: accountId,
  }
}

const resolver = new Resolver()
resolver.define('jiraWork', async ({ context }) => {
  try {
    const viewer = identity(context)
    const binding = process.env.MESITEIA_JIRA_BINDING
    if (binding !== 'discover') {
      const config = readJiraBinding(binding ?? '')
      if (config.cloudId !== viewer.cloudId) throw Error('Incorrect site')
      return { mode: 'fixed' }
    }
    return await discoverWork(
      viewer,
      process.env.FORGE_BRIDGE_SIGNING_KEY ?? '',
      async (jql, count) => {
        const response = await api
          .asUser()
          .requestJira(
            route`/rest/api/3/search/jql?jql=${jql}&maxResults=${count}&fields=summary,status,assignee,issuelinks`,
            { method: 'GET', signal: AbortSignal.timeout(4000) },
          )
        if (!response.ok) throw Error('Jira search unavailable')
        return response.json()
      },
    )
  } catch (error) {
    if (error instanceof NeedsAuthenticationError) throw error
    return { mode: 'unavailable' }
  }
})
resolver.define('api', async ({ payload, context }) => {
  try {
    const { json, signature, accessLost } = await signCommand(
      payload,
      identity(context),
      process.env.MESITEIA_JIRA_BINDING ?? '',
      process.env.FORGE_BRIDGE_SIGNING_KEY ?? '',
      async (key, delegate) => {
        const user = delegate ? api.asUser(delegate) : api.asUser()
        const response = await user.requestJira(
          route`/rest/api/3/issue/${key}?fields=summary,status,assignee,issuelinks`,
          { method: 'GET', signal: AbortSignal.timeout(4000) },
        )
        if (response.ok) return response.json()
      },
    )
    const response = await invokeRemote('mesiteia-api', {
      method: 'POST',
      path: forgePath,
      body: json,
      headers: {
        'Content-Type': 'application/json',
        'X-Mesiteia-Signature': signature,
      },
    })
    return await readRemoteResponse(response, accessLost)
  } catch (error) {
    if (error instanceof NeedsAuthenticationError) throw error
    // Forge exposes resolver exceptions to the caller. Keep private details out of errors.
    throw new Error(
      'Unable to complete this request. Check Mesiteia access and reconnect.',
    )
  }
})
export const handler = resolver.getDefinitions()
