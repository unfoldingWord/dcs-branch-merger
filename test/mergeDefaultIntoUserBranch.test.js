import { mergeDefaultIntoUserBranch } from '../src'
import { installFakeDcs, args, prFixture, REPO_PATH, TOKEN } from './helpers/fakeDcs'

// Brings the changes on master into the user branch, by updating the branch's PR.
describe('mergeDefaultIntoUserBranch', () => {
  let dcs
  beforeEach(() => { dcs = installFakeDcs() })

  const updatePath = (branch) => `${REPO_PATH}/pulls/${prFixture(branch).number}/update`
  const updateRequests = () => dcs.calls.filter((call) => call.path.endsWith('/update'))
  const result = (changes) => ({
    mergeNeeded: false, conflict: false, success: false, userBranchDeleted: false,
    error: false, message: '', ...changes,
  })

  describe('when the branch is behind master', () => {
    it.each(['branch-behind', 'branch-behind-and-ahead'])('%s: updates the branch', async (branch) => {
      expect(await mergeDefaultIntoUserBranch(args(branch))).toEqual(result({ success: true }))

      const [update, ...others] = updateRequests()
      expect(others).toEqual([])
      expect(update).toMatchObject({
        method: 'POST',
        path: updatePath(branch),
        headers: { authorization: `Bearer ${TOKEN}` },
      })
    })
  })

  describe('when the branch has nothing to pick up', () => {
    it.each(['branch-is-same', 'branch-ahead'])('%s: succeeds without updating', async (branch) => {
      expect(await mergeDefaultIntoUserBranch(args(branch))).toEqual(
        result({ success: true, message: 'no merge needed' })
      )
      expect(updateRequests()).toEqual([])
    })
  })

  it('leaves a conflicting branch alone', async () => {
    expect(await mergeDefaultIntoUserBranch(args('branch-conflicts'))).toEqual(
      result({ conflict: true })
    )
    expect(updateRequests()).toEqual([])
  })

  it('opens the PR first when the branch has none', async () => {
    dcs = installFakeDcs({ existingPr: false })

    expect(await mergeDefaultIntoUserBranch(args('branch-behind'))).toEqual(result({ success: true }))
    expect(dcs.log()).toEqual([
      'GET /user',
      `GET ${REPO_PATH}`,
      `POST ${REPO_PATH}/pulls`,
      `POST ${updatePath('branch-behind')}`,
    ])
  })

  describe('when the update fails', () => {
    it('passes on the message from DCS', async () => {
      dcs.respond('POST', updatePath('branch-behind'), {
        status: 409, json: { message: 'merge failed because of conflict' },
      })

      expect(await mergeDefaultIntoUserBranch(args('branch-behind'))).toEqual(
        result({ mergeNeeded: true, error: true, message: 'merge failed because of conflict' })
      )
    })

    it('reports a network failure', async () => {
      dcs.respond('POST', updatePath('branch-behind'), new TypeError('Failed to fetch'))

      expect(await mergeDefaultIntoUserBranch(args('branch-behind'))).toEqual(
        result({ mergeNeeded: true, error: true, message: 'Failed to fetch' })
      )
    })
  })

  describe('when the PR cannot be found or opened', () => {
    it('reports a branch that does not exist', async () => {
      expect(await mergeDefaultIntoUserBranch(args('no-such-branch'))).toEqual(
        result({ error: true, message: 'branch no-such-branch does not exist' })
      )
    })

    it('reports a repository that does not exist', async () => {
      expect(await mergeDefaultIntoUserBranch(args('branch-behind', { repo: 'no_such_repo' }))).toEqual(
        result({ error: true, message: "repository dcs-poc-org/no_such_repo doesn't exist" })
      )
    })

    it('reports a token that DCS rejects', async () => {
      expect(await mergeDefaultIntoUserBranch(args('branch-behind', { tokenid: 'wrong-token' }))).toEqual(
        result({ error: true, message: 'invalid token' })
      )
      expect(updateRequests()).toEqual([])
    })
  })
})
