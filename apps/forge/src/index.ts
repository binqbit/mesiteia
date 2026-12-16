import api, { getAppContext, invokeRemote, route } from '@forge/api'
import Resolver from '@forge/resolver'
import { forgePath } from '../../../libs/common/jira'
import { readRemoteResponse, signCommand } from './bridge'

const resolver = new Resolver()
resolver.define('api', async ({ payload, context }) => {
  try {
    if (!context.accountId || !context.cloudId || context.actorAccountId)
      throw new Error('User required')
    const { json, signature } = await signCommand(
      payload,
      {
        installationId: getAppContext().installationAri.toString(),
        cloudId: context.cloudId,
        actor: context.accountId,
      },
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
    return await readRemoteResponse(response)
  } catch {
    // Forge exposes resolver exceptions to the caller. Keep private details out of errors.
    throw new Error(
      'Unable to complete this request. Check Mesiteia access and reconnect.',
    )
  }
})
export const handler = resolver.getDefinitions()
