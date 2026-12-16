import type { TestContext } from 'node:test'

type Request = {
  target: {
    type: string
    remote: string
    provider?: string
    accountId?: string
  }
  path: string
  init: RequestInit
}

// Replace only the two platform hooks used by the installed Forge SDK. Exercise
// the registered resolver, route builder, asUser and invokeRemote unchanged.
export function forgePlatform(t: TestContext, moduleKey: string) {
  const requests: Request[] = []
  const responses: Response[] = []
  const stub = (object: object, name: string, value: unknown) => {
    const previous = Object.getOwnPropertyDescriptor(object, name)
    Reflect.set(object, name, value)
    t.after(() => {
      if (previous) Object.defineProperty(object, name, previous)
      else Reflect.deleteProperty(object, name)
    })
  }
  stub(globalThis, '__forge_runtime__', {
    appContext: {
      installationId: 'test-install',
      moduleKey,
    },
    lambdaContext: {},
  })
  stub(
    globalThis,
    '__forge_fetch__',
    async (target: Request['target'], path: string, init: RequestInit) => {
      requests.push({ target, path, init })
      return responses.shift() ?? new Response(null, { status: 500 })
    },
  )
  return { requests, responses, stub }
}
