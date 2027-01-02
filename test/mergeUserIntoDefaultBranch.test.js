import { mergeUserIntoDefaultBranch } from '../src'
import { installFakeDcs, args, prFixture, REPO_PATH, TOKEN } from './helpers/fakeDcs'

// Merges the user branch into master, by merging the branch's PR.
describe('mergeUserIntoDefaultBranch', () => {
  let dcs
  beforeEach(() => { dcs = installFakeDcs() })

  const pullPath = (branch) => `${REPO_PATH}/pulls/${prFixture(branch).number}`
  const mergeRequests = () => dcs.calls.filter((call) => call.path.endsWith('/merge'))
  const result = (branch, changes) => ({
    mergeNeeded: false, conflict: false, success: false, userBranchDeleted: false,
    error: false, message: '', pullRequest: prFixture(branch).url, ...changes,
  })

  describe('when the branch has changes for master', () => {
    it.each(['branch-ahead', 'branch-behind-and-ahead'])('%s: merges the PR', async (branch) => {
      expect(await mergeUserIntoDefaultBranch(args(branch))).toEqual(
        result(branch, { success: true, userBranchDeleted: true })
      )

      const [merge, ...others] = mergeRequests()
      expect(others).toEqual([])
      expect(merge).toMatchObject({
        method: 'POST',
        path: `${pullPath(branch)}/merge`,
        headers: { authorization: `Bearer ${TOKEN}` },
      })
    })

    it('squashes, and asks DCS to delete the branch', async () => {
      await mergeUserIntoDefaultBranch(args('branch-ahead'))

      expect(JSON.parse(mergeRequests()[0].body)).toEqual({
        Do: 'squash', delete_branch_after_merge: true, force_merge: true,
      })
    })
  })

  describe('when the branch has nothing for master', () => {
    it.each(['branch-is-same', 'branch-behind'])('%s: succeeds without merging', async (branch) => {
      expect(await mergeUserIntoDefaultBranch(args(branch))).toEqual(
        result(branch, { success: true, message: 'no merge needed' })
      )
      expect(mergeRequests()).toEqual([])
    })
  })

  it('leaves a conflicting branch alone', async () => {
    expect(await mergeUserIntoDefaultBranch(args('branch-conflicts'))).toEqual(
      result('branch-conflicts', { conflict: true })
    )
    expect(mergeRequests()).toEqual([])
  })

  describe('with a PR description', () => {
    const prDescription = 'Notes for Titus, checked by the team'

    it('puts the description on the PR before merging it', async () => {
      const merged = await mergeUserIntoDefaultBranch(args('branch-ahead', { prDescription }))

      expect(merged).toMatchObject({ success: true, userBranchDeleted: true })
      expect(dcs.log().slice(-2)).toEqual([
        `PATCH ${pullPath('branch-ahead')}`,
        `POST ${pullPath('branch-ahead')}/merge`,
      ])
      const [edit] = dcs.requests('PATCH', pullPath('branch-ahead'))
      expect(JSON.parse(edit.body)).toEqual({ body: prDescription })
    })

    it('does not merge when the description cannot be saved', async () => {
      dcs.respond('PATCH', pullPath('branch-ahead'), { status: 500, json: { message: 'internal error' } })

      expect(await mergeUserIntoDefaultBranch(args('branch-ahead', { prDescription }))).toEqual(
        result('branch-ahead', {
          mergeNeeded: true, error: true, message: 'Unknown error on update to PR, status 500',
        })
      )
      expect(mergeRequests()).toEqual([])
    })
  })

  describe('when the merge fails', () => {
    it('passes on the message from DCS', async () => {
      dcs.respond('POST', `${pullPath('branch-ahead')}/merge`, {
        status: 405, json: { message: 'Please try again later' },
      })

      expect(await mergeUserIntoDefaultBranch(args('branch-ahead'))).toEqual(
        result('branch-ahead', { mergeNeeded: true, error: true, message: 'Please try again later' })
      )
    })

    it('reports a network failure', async () => {
      dcs.respond('POST', `${pullPath('branch-ahead')}/merge`, new TypeError('Failed to fetch'))

      expect(await mergeUserIntoDefaultBranch(args('branch-ahead'))).toEqual(
        result('branch-ahead', { mergeNeeded: true, error: true, message: 'Failed to fetch' })
      )
    })
  })

  describe('when the PR cannot be found or opened', () => {
    const failed = (message) => ({ ...result('branch-ahead', { error: true, message }), pullRequest: '' })

    it('reports a branch that does not exist', async () => {
      expect(await mergeUserIntoDefaultBranch(args('no-such-branch'))).toEqual(
        failed('branch no-such-branch does not exist')
      )
    })

    it('reports a repository that does not exist', async () => {
      expect(await mergeUserIntoDefaultBranch(args('branch-ahead', { repo: 'no_such_repo' }))).toEqual(
        failed("repository dcs-poc-org/no_such_repo doesn't exist")
      )
    })

    it('reports a token that DCS rejects', async () => {
      expect(await mergeUserIntoDefaultBranch(args('branch-ahead', { tokenid: 'wrong-token' }))).toEqual(
        failed('invalid token')
      )
      expect(mergeRequests()).toEqual([])
    })
  })
})
