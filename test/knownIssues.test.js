/**
 * Defects found while writing the tests. Each test states what the library
 * should do, and is marked `it.failing` because it does not do that yet.
 *
 * Jest reports an `it.failing` test as passed while the defect is there, and as
 * failed once the defect is fixed. When that happens, move the test into the
 * file for the function it covers and make it a plain `it`.
 */
import {
  checkMergeDefaultIntoUserBranch,
  checkMergeUserIntoDefaultBranch,
  mergeDefaultIntoUserBranch,
  mergeUserIntoDefaultBranch,
} from '../src'
import { installFakeDcs, args, prFixture, REPO_PATH, USER, MASTER_SHA } from './helpers/fakeDcs'

describe('known issues', () => {
  let dcs
  beforeEach(() => { dcs = installFakeDcs() })

  // common.js builds request bodies by pasting values into a JSON string.
  it.failing('sends valid JSON when the PR description has quotes or line breaks', async () => {
    dcs = installFakeDcs({ existingPr: false })
    const prDescription = 'Fixed the "Titus" notes\nand checked them'

    await checkMergeUserIntoDefaultBranch(args('branch-ahead', { prDescription }))

    const [create] = dcs.requests('POST', `${REPO_PATH}/pulls`)
    expect(JSON.parse(create.body).body).toBe(prDescription)
  })

  // The two merge functions read `mergeable` once. The two check functions
  // poll while the status is CHECKING, for the reason pullRequestMergeableHack.js gives.
  it.failing.each([
    ['mergeDefaultIntoUserBranch', mergeDefaultIntoUserBranch, 'branch-behind'],
    ['mergeUserIntoDefaultBranch', mergeUserIntoDefaultBranch, 'branch-ahead'],
  ])('%s waits while DCS is still checking the PR', async (name, merge, branch) => {
    const pr = prFixture(branch)
    dcs.respond('GET', `${REPO_PATH}/pulls/${pr.number}`, [
      { status: 200, json: { ...pr, mergeable: false, status: 'CHECKING' } },
      { status: 200, json: pr },
    ])

    expect(await merge(args(branch))).toMatchObject({ conflict: false, success: true })
  })

  // checkFilenameUpdateable means to answer false when a file lookup fails,
  // but the comparison that follows overwrites that answer.
  it.failing('does not ask for a merge when one of the two file lookups fails', async () => {
    dcs.respond(
      'GET',
      (call) => call.path.includes('/contents/') && call.query.ref === MASTER_SHA,
      new TypeError('Failed to fetch')
    )

    // tn_ZEP.tsv is the same in both commits, so there is nothing to merge
    const result = await checkMergeDefaultIntoUserBranch(args('branch-behind', { filename: 'tn_ZEP.tsv' }))

    expect(result.mergeNeeded).toBe(false)
  })

  // getPrJson returns whatever DCS sent, even for an error status, and the
  // callers read fields from it outside their try/catch.
  it.failing.each([
    ['checkMergeDefaultIntoUserBranch', checkMergeDefaultIntoUserBranch],
    ['checkMergeUserIntoDefaultBranch', checkMergeUserIntoDefaultBranch],
    ['mergeDefaultIntoUserBranch', mergeDefaultIntoUserBranch],
    ['mergeUserIntoDefaultBranch', mergeUserIntoDefaultBranch],
  ])('%s returns an error result when the open PR cannot be read', async (name, fn) => {
    dcs.respond('GET', `${REPO_PATH}/pulls/2`, { status: 500, json: { message: 'internal error' } })

    await expect(fn(args('branch-behind'))).resolves.toMatchObject({ error: true })
  })

  // getUserJson passes the token to console.error when DCS answers anything but 200.
  it.failing('keeps the access token out of the console', async () => {
    await checkMergeDefaultIntoUserBranch(args('branch-behind', { tokenid: 'wrong-token' }))

    const logged = [...console.error.mock.calls, ...console.log.mock.calls].flat().join(' ')
    expect(logged).not.toContain('wrong-token')
  })

  // getRepoJson returns an Error instead of throwing it, so the caller goes on
  // and asks for a PR into a branch called "undefined".
  it.failing('stops when the repository cannot be read', async () => {
    dcs.respond('GET', REPO_PATH, new TypeError('Failed to fetch'))

    const result = await checkMergeDefaultIntoUserBranch(args('branch-behind', { userId: USER }))

    expect(dcs.requests('POST', `${REPO_PATH}/pulls`)).toEqual([])
    expect(result.error).toBe(true)
  })
})
