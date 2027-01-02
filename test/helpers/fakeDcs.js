/**
 * A stand-in for the DCS API, built on the files in test/fixtures.
 *
 * installFakeDcs() replaces global fetch, so the library under test talks to
 * this fake and never to a real server. It answers the same routes the library
 * calls and records every request, so a test can check what was sent.
 *
 * The fake is shallow: it does not change branches when a pull request is
 * updated or merged. It only remembers which branches have an open PR.
 */
import { readFileSync } from 'fs'
import { join } from 'path'

export const SERVER = 'https://qa.door43.org'
export const OWNER = 'dcs-poc-org'
export const REPO = 'en_tn'
export const TOKEN = 'test-token'
export const USER = 'test-user'

// tip of master, and the commit the behind/diverged branches were cut from
export const MASTER_SHA = '2d137737c84b93c4336d1de2937f89269fba9e93'
export const MERGE_BASE_SHA = '3a02625ab1a7c9dd821eb5692805961ecae7ccab'

export const BRANCHES = [
  'branch-is-same',
  'branch-behind',
  'branch-ahead',
  'branch-behind-and-ahead',
  'branch-conflicts',
]

// request paths are given relative to the API root, for example `${REPO_PATH}/pulls/2`
const API_ROOT = '/api/v1'
export const REPO_PATH = `/repos/${OWNER}/${REPO}`

// read from disk every time, so a test can change what it gets back
export const fixture = (name) =>
  JSON.parse(readFileSync(join(__dirname, '..', 'fixtures', name), 'utf8'))

export const prFixture = (branch) => fixture(`pulls/${branch}.json`)

// the arguments every exported function takes
export const args = (userBranch, extra = {}) => ({
  server: SERVER, owner: OWNER, repo: REPO, userBranch, tokenid: TOKEN, ...extra,
})

/**
 * A response is one of:
 *   { status, json }   an HTTP response; leave json out for an empty body
 *   an Error           the request fails, as when the network is down
 *   (call) => response decided per request
 *   [response, ...]    one per request in order; the last one repeats
 */
const toResponse = (spec, call) => {
  if (typeof spec === 'function') return toResponse(spec(call), call)
  if (spec instanceof Error) throw spec
  const { status, json } = spec
  return new Response(json === undefined ? null : JSON.stringify(json), {
    status, headers: { 'Content-Type': 'application/json' },
  })
}

export function createFakeDcs({ existingPr = true } = {}) {
  const errors = fixture('errors.json')
  const contents = fixture('contents.json')
  const prs = BRANCHES.map(prFixture)
  const prByBranch = (branch) => prs.find((pr) => pr.head.ref === branch)
  const prByNumber = (number) => prs.find((pr) => `${pr.number}` === `${number}`)
  const branchesWithOpenPr = new Set(existingPr ? BRANCHES : [])

  const calls = []
  const unhandled = []
  const overrides = []

  const authorized = (call) => call.headers.authorization === `Bearer ${TOKEN}`
  const unauthorized = { status: 401, json: errors.tokenRequired }
  const notFound = { status: 404, json: errors.notFound }
  const withToken = (handler) => (call, match) =>
    authorized(call) ? handler(call, match) : unauthorized
  const withPr = (handler) => (call, match) => {
    const pr = prByNumber(match[1])
    return pr ? handler(pr, call) : notFound
  }

  const routes = [
    ['GET', /^\/user$/, withToken(() => ({ status: 200, json: fixture('user.json') }))],

    ['GET', new RegExp(`^${REPO_PATH}$`), () => ({ status: 200, json: fixture('repo.json') })],
    ['GET', /^\/repos\/[^/]+\/[^/]+$/, () => notFound],

    // opening a PR: 409 when the branch already has one, 404 for an unknown branch
    ['POST', new RegExp(`^${REPO_PATH}/pulls$`), withToken((call) => {
      let request
      try {
        request = JSON.parse(call.body)
      } catch (e) {
        return { status: 400, json: { message: 'fake DCS could not parse the request body as JSON' } }
      }
      const pr = prByBranch(request.head)
      if (!pr || request.base !== pr.base.ref) return notFound
      if (branchesWithOpenPr.has(request.head)) {
        const message = errors.pullRequestAlreadyExists.message
          .replace('{number}', pr.number)
          .replace('{branch}', request.head)
        return { status: 409, json: { ...errors.pullRequestAlreadyExists, message } }
      }
      branchesWithOpenPr.add(request.head)
      return { status: 201, json: { ...pr, body: request.body } }
    })],

    ['GET', new RegExp(`^${REPO_PATH}/pulls/(\\d+)$`), withPr((pr) => ({ status: 200, json: pr }))],

    // editing a PR answers 201 on success
    ['PATCH', new RegExp(`^${REPO_PATH}/pulls/(\\d+)$`), withToken(withPr((pr, call) => (
      { status: 201, json: { ...pr, ...JSON.parse(call.body) } }
    )))],

    ['POST', new RegExp(`^${REPO_PATH}/pulls/(\\d+)/update$`), withToken(withPr(() => ({ status: 200 })))],
    ['POST', new RegExp(`^${REPO_PATH}/pulls/(\\d+)/merge$`), withToken(withPr(() => ({ status: 200 })))],

    ['GET', new RegExp(`^${REPO_PATH}/contents/(.+)$`), (call, match) => {
      const file = (contents[call.query.ref] || {})[match[1]]
      if (file) return { status: 200, json: file }
      const message = `object does not exist [id: , rel_path: ${match[1]}]`
      return { status: 404, json: { ...errors.fileNotFound, message } }
    }],
  ]

  const matches = (where, call) =>
    typeof where === 'function' ? where(call) : where === call.path

  const fetch = async (input, init = {}) => {
    const url = new URL(String(input))
    const call = {
      method: (init.method || 'GET').toUpperCase(),
      url: String(input),
      // relative to the API root, without the slash the library leaves before "?ref="
      path: url.pathname.replace(API_ROOT, '').replace(/\/$/, ''),
      query: Object.fromEntries(url.searchParams),
      headers: Object.fromEntries(new Headers(init.headers || {})),
      body: init.body,
    }
    calls.push(call)

    const override = overrides.find((o) => o.method === call.method && matches(o.where, call))
    if (override) {
      const spec = Array.isArray(override.spec)
        ? (override.spec.length > 1 ? override.spec.shift() : override.spec[0])
        : override.spec
      return toResponse(spec, call)
    }

    for (const [method, pattern, handler] of routes) {
      const match = method === call.method && call.path.match(pattern)
      if (match) return toResponse(handler(call, match), call)
    }

    unhandled.push(`${call.method} ${call.url}`)
    throw new Error(`fake DCS has no route for ${call.method} ${call.url}`)
  }

  return {
    fetch,
    calls,
    unhandled,
    // file entries by commit and file name; a test can add or remove entries
    contents,
    /** Answer a request differently. `where` is a path or a function of the call. The newest override wins. */
    respond(method, where, spec) {
      overrides.unshift({ method, where, spec: Array.isArray(spec) ? [...spec] : spec })
    },
    /** The recorded requests with this method and path. */
    requests(method, path) {
      return calls.filter((call) => call.method === method && call.path === path)
    },
    /** Every request in order, as "METHOD /path". */
    log() {
      return calls.map((call) => `${call.method} ${call.path}`)
    },
  }
}

const noNetwork = () => {
  throw new Error('Unmocked fetch: tests must not reach the network. Call installFakeDcs() first.')
}

let installed = null

export function installFakeDcs(options) {
  installed = createFakeDcs(options)
  global.fetch = installed.fetch
  return installed
}

/** Puts the no-network guard back, and returns the fake that was installed, if any. */
export function uninstallFakeDcs() {
  const dcs = installed
  installed = null
  global.fetch = noNetwork
  return dcs
}
