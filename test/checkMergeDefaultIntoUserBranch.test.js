import { checkMergeDefaultIntoUserBranch } from '../src'
import {
  installFakeDcs, args, prFixture, REPO_PATH, MASTER_SHA, MERGE_BASE_SHA,
} from './helpers/fakeDcs'

// Does the user branch need the changes that landed on master?
describe('checkMergeDefaultIntoUserBranch', () => {
  let dcs
  beforeEach(() => { dcs = installFakeDcs() })

  const contentRequests = () => dcs.calls.filter((call) => call.path.includes('/contents/'))

  describe('for each state of the user branch', () => {
    it.each([
      ['branch-is-same', { mergeNeeded: false, conflict: false }],
      ['branch-behind', { mergeNeeded: true, conflict: false }],
      ['branch-ahead', { mergeNeeded: false, conflict: false }],
      ['branch-behind-and-ahead', { mergeNeeded: true, conflict: false }],
      ['branch-conflicts', { mergeNeeded: false, conflict: true }],
    ])('%s', async (branch, expected) => {
      const result = await checkMergeDefaultIntoUserBranch(args(branch))

      expect(result).toEqual({
        ...expected, error: false, message: '', pullRequest: prFixture(branch).url,
      })
    })
  })

  // tn_TIT.tsv changed on master after the branches were cut; tn_ZEP.tsv did not
  describe('narrowed to one file', () => {
    it.each([
      ['branch-behind', 'tn_TIT.tsv', true],
      ['branch-behind', 'tn_ZEP.tsv', false],
      ['branch-behind-and-ahead', 'tn_TIT.tsv', true],
      ['branch-behind-and-ahead', 'tn_ZEP.tsv', false],
      ['branch-ahead', 'tn_TIT.tsv', false],
      ['branch-is-same', 'tn_TIT.tsv', false],
    ])('%s with %s: mergeNeeded is %s', async (branch, filename, mergeNeeded) => {
      const result = await checkMergeDefaultIntoUserBranch(args(branch, { filename }))

      expect(result).toMatchObject({ mergeNeeded, conflict: false, error: false })
    })

    it('compares the file at the merge base with the file on master', async () => {
      await checkMergeDefaultIntoUserBranch(args('branch-behind', { filename: 'tn_TIT.tsv' }))

      expect(contentRequests().map((call) => [call.path, call.query.ref])).toEqual([
        [`${REPO_PATH}/contents/tn_TIT.tsv`, MERGE_BASE_SHA],
        [`${REPO_PATH}/contents/tn_TIT.tsv`, MASTER_SHA],
      ])
    })

    it('does not look at the file when master has not moved', async () => {
      await checkMergeDefaultIntoUserBranch(args('branch-ahead', { filename: 'tn_TIT.tsv' }))

      expect(contentRequests()).toEqual([])
    })

    it('reports a conflict anywhere in the branch without looking at the file', async () => {
      const result = await checkMergeDefaultIntoUserBranch(
        args('branch-conflicts', { filename: 'tn_ZEP.tsv' })
      )

      expect(result).toMatchObject({ mergeNeeded: false, conflict: true, error: false })
      expect(contentRequests()).toEqual([])
    })

    it('needs a merge for a file that was added on master', async () => {
      dcs.contents[MASTER_SHA]['tn_NEW.tsv'] = {
        name: 'tn_NEW.tsv', path: 'tn_NEW.tsv', type: 'file',
        sha: '1111111111111111111111111111111111111111',
      }

      const result = await checkMergeDefaultIntoUserBranch(
        args('branch-behind', { filename: 'tn_NEW.tsv' })
      )

      expect(result.mergeNeeded).toBe(true)
    })

    it('needs no merge for a file that is in neither commit', async () => {
      const result = await checkMergeDefaultIntoUserBranch(
        args('branch-behind', { filename: 'no_such_file.tsv' })
      )

      expect(result).toMatchObject({ mergeNeeded: false, error: false })
    })
  })

  // DCS reports mergeable: false while it is still checking a PR
  describe('while DCS is still checking the PR', () => {
    const pullPath = `${REPO_PATH}/pulls/2`
    const checking = { status: 200, json: { ...prFixture('branch-behind'), mergeable: false, status: 'CHECKING' } }
    const settled = { status: 200, json: prFixture('branch-behind') }

    it('asks again until the status settles', async () => {
      dcs.respond('GET', pullPath, [checking, checking, settled])

      const result = await checkMergeDefaultIntoUserBranch(args('branch-behind'))

      expect(result).toMatchObject({ mergeNeeded: true, conflict: false, error: false })
      expect(dcs.requests('GET', pullPath)).toHaveLength(3)
    })

    it('gives up after six attempts and reports a conflict', async () => {
      dcs.respond('GET', pullPath, checking)

      const result = await checkMergeDefaultIntoUserBranch(args('branch-behind'))

      expect(result).toMatchObject({ mergeNeeded: false, conflict: true, error: false })
      expect(dcs.requests('GET', pullPath)).toHaveLength(6)
    })
  })

  describe('when the PR cannot be found or opened', () => {
    const failed = (message) => ({
      mergeNeeded: false, conflict: false, error: true, message, pullRequest: '',
    })

    it('reports a branch that does not exist', async () => {
      const result = await checkMergeDefaultIntoUserBranch(args('no-such-branch'))

      expect(result).toEqual(failed('branch no-such-branch does not exist'))
    })

    it('reports a repository that does not exist', async () => {
      const result = await checkMergeDefaultIntoUserBranch(
        args('branch-behind', { repo: 'no_such_repo' })
      )

      expect(result).toEqual(failed("repository dcs-poc-org/no_such_repo doesn't exist"))
    })

    it('reports a token that DCS rejects', async () => {
      const result = await checkMergeDefaultIntoUserBranch(
        args('branch-behind', { tokenid: 'wrong-token' })
      )

      expect(result).toEqual(failed('invalid token'))
    })

    it('reports a server error', async () => {
      dcs.respond('POST', `${REPO_PATH}/pulls`, { status: 500, json: { message: 'internal error' } })

      const result = await checkMergeDefaultIntoUserBranch(args('branch-behind'))

      expect(result).toEqual(failed('unknown error'))
    })

    it('reports a network failure', async () => {
      dcs.respond('GET', '/user', new TypeError('Failed to fetch'))

      const result = await checkMergeDefaultIntoUserBranch(args('branch-behind'))

      expect(result).toEqual(failed('Failed to fetch'))
    })
  })
})
