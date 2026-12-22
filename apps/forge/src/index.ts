import api, {
  getAppContext,
  invokeRemote,
  route,
  NeedsAuthenticationError,
} from '@forge/api'
import Resolver from '@forge/resolver'
import { discoverWork } from './picker'
import { isRecord } from './issues'
import {
  forgePath,
  isIssueKey,
  readBridgeKey,
  readJiraBinding,
} from '../../../libs/common/jira'
import { readRemoteResponse, signCommand } from './bridge'

function identity(context: Record<string, unknown>) {
  const { accountId, cloudId, actorAccountId } = context
  const { installationAri } = getAppContext()
  if (
    typeof accountId !== 'string' ||
    !accountId ||
    typeof cloudId !== 'string' ||
    !cloudId ||
    actorAccountId !== undefined ||
    !installationAri.installationId
  )
    throw new Error('Sign in with your own Jira account.')
  return {
    installationId: installationAri.toString(),
    cloudId,
    actor: accountId,
  }
}

async function readIssue(key: string, delegate?: string) {
  const user = delegate ? api.asUser(delegate) : api.asUser()
  const response = await user.requestJira(
    route`/rest/api/3/issue/${key}?fields=summary,status,assignee,issuelinks`,
    { method: 'GET', signal: AbortSignal.timeout(4000) },
  )
  if (response.ok) return response.json()
  if (response.status !== 403 && response.status !== 404)
    throw Error('Jira issue unavailable')
}

// The browser may ask for its normal picker, never for an arbitrary issue.
function currentIssue(extension: unknown) {
  const issue = isRecord(extension) && extension.issue
  if (
    !isRecord(issue) ||
    !isIssueKey(issue.key) ||
    typeof issue.id !== 'string' ||
    !/^[1-9]\d{0,31}$/.test(issue.id)
  )
    throw Error('Missing Jira issue context')
  return { key: issue.key, id: issue.id, read: readIssue }
}

const resolver = new Resolver()
resolver.define('jiraWork', async ({ context, payload }) => {
  let focused = false
  let privateAvailable = false
  try {
    const viewer = identity(context)
    const extension: unknown = context.extension
    focused =
      payload?.scope !== 'assigned' &&
      (getAppContext().moduleKey === 'mesiteia-issue' ||
        (isRecord(extension) && extension.type === 'jira:issueAction'))
    const binding = process.env.MESITEIA_JIRA_BINDING
    if (binding !== 'discover') {
      const config = readJiraBinding(binding ?? '')
      if (config.cloudId !== viewer.cloudId) throw Error('Incorrect site')
      // A fixed team may be unrelated to the open issue. Let the viewer decide.
      return { mode: focused ? 'configured' : 'fixed' }
    }
    const secret = process.env.FORGE_BRIDGE_SIGNING_KEY ?? ''
    // An unavailable Jira search should not prevent a signed private call.
    readBridgeKey(secret)
    privateAvailable = true
    const work = await discoverWork(
      viewer,
      secret,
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
      focused ? currentIssue(extension) : undefined,
    )
    return work.mode === 'select' ? { ...work, privateAvailable: true } : work
  } catch (error) {
    if (error instanceof NeedsAuthenticationError) throw error
    return {
      mode: 'unavailable',
      ...(focused && { focused: true }),
      ...(privateAvailable && { privateAvailable: true }),
    }
  }
})
resolver.define('api', async ({ payload, context }) => {
  try {
    const { json, signature, accessLost } = await signCommand(
      payload,
      identity(context),
      process.env.MESITEIA_JIRA_BINDING ?? '',
      process.env.FORGE_BRIDGE_SIGNING_KEY ?? '',
      readIssue,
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
