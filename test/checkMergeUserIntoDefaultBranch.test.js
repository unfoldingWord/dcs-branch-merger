import { checkMergeUserIntoDefaultBranch } from '../src'
import { installFakeDcs, args, prFixture, REPO_PATH } from './helpers/fakeDcs'

// Does the user branch have changes that master does not?
describe('checkMergeUserIntoDefaultBranch', () => {
  let dcs
  beforeEach(() => { dcs = installFakeDcs() })

  describe('for each state of the user branch', () => {
    it.each([
      ['branch-is-same', { mergeNeeded: false, conflict: false }],
      ['branch-behind', { mergeNeeded: false, conflict: false }],
      ['branch-ahead', { mergeNeeded: true, conflict: false }],
      ['branch-behind-and-ahead', { mergeNeeded: true, conflict: false }],
      ['branch-conflicts', { mergeNeeded: false, conflict: true }],
    ])('%s', async (branch, expected) => {
      const result = await checkMergeUserIntoDefaultBranch(args(branch))

      expect(result).toEqual({
        ...expected, error: false, message: '', pullRequest: prFixture(branch).url,
      })
    })
  })

  it('gives the same answer when it has to open the PR first', async () => {
    dcs = installFakeDcs({ existingPr: false })

    const result = await checkMergeUserIntoDefaultBranch(args('branch-ahead'))

    expect(result).toEqual({
      mergeNeeded: true, conflict: false, error: false, message: '',
      pullRequest: prFixture('branch-ahead').url,
    })
    expect(dcs.requests('GET', `${REPO_PATH}/pulls/1`)).toEqual([])
  })

  // DCS reports mergeable: false while it is still checking a PR
  describe('while DCS is still checking the PR', () => {
    const pullPath = `${REPO_PATH}/pulls/1`
    const checking = { status: 200, json: { ...prFixture('branch-ahead'), mergeable: false, status: 'CHECKING' } }
    const settled = { status: 200, json: prFixture('branch-ahead') }

    it('asks again until the status settles', async () => {
      dcs.respond('GET', pullPath, [checking, settled])

      const result = await checkMergeUserIntoDefaultBranch(args('branch-ahead'))

      expect(result).toMatchObject({ mergeNeeded: true, conflict: false, error: false })
      expect(dcs.requests('GET', pullPath)).toHaveLength(2)
    })

    it('gives up after six attempts and reports a conflict', async () => {
      dcs.respond('GET', pullPath, checking)

      const result = await checkMergeUserIntoDefaultBranch(args('branch-ahead'))

      expect(result).toMatchObject({ mergeNeeded: false, conflict: true, error: false })
      expect(dcs.requests('GET', pullPath)).toHaveLength(6)
    })
  })

  describe('when the PR cannot be found or opened', () => {
    const failed = (message) => ({
      mergeNeeded: false, conflict: false, error: true, message, pullRequest: '',
    })

    it('reports a branch that does not exist', async () => {
      const result = await checkMergeUserIntoDefaultBranch(args('no-such-branch'))

      expect(result).toEqual(failed('branch no-such-branch does not exist'))
    })

    it('reports a repository that does not exist', async () => {
      const result = await checkMergeUserIntoDefaultBranch(
        args('branch-ahead', { repo: 'no_such_repo' })
      )

      expect(result).toEqual(failed("repository dcs-poc-org/no_such_repo doesn't exist"))
    })

    it('reports a token that DCS rejects', async () => {
      const result = await checkMergeUserIntoDefaultBranch(
        args('branch-ahead', { tokenid: 'wrong-token' })
      )

      expect(result).toEqual(failed('invalid token'))
    })
  })
})
