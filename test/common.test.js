import {
  checkMergeDefaultIntoUserBranch,
  checkMergeUserIntoDefaultBranch,
  mergeDefaultIntoUserBranch,
  mergeUserIntoDefaultBranch,
} from '../src'
import { getPrJsonByUserBranch, checkFilenameUpdateable, getContentsSha } from '../src/core/common'
import {
  installFakeDcs, args, prFixture, fixture,
  SERVER, OWNER, REPO, REPO_PATH, TOKEN, USER, MASTER_SHA, MERGE_BASE_SHA,
} from './helpers/fakeDcs'

describe('getPrJsonByUserBranch', () => {
  let dcs
  beforeEach(() => { dcs = installFakeDcs() })

  const createRequest = () => dcs.requests('POST', `${REPO_PATH}/pulls`)[0]

  it('returns the open PR for a branch that already has one', async () => {
    const pr = await getPrJsonByUserBranch(args('branch-behind'))

    expect(pr).toEqual(prFixture('branch-behind'))
    expect(dcs.log()).toEqual([
      'GET /user',
      `GET ${REPO_PATH}`,
      `POST ${REPO_PATH}/pulls`,
      `GET ${REPO_PATH}/pulls/2`,
    ])
  })

  it('opens a PR for a branch that has none', async () => {
    dcs = installFakeDcs({ existingPr: false })

    const pr = await getPrJsonByUserBranch(args('branch-behind'))

    expect(pr).toMatchObject({ number: 2, head: { ref: 'branch-behind' } })
    expect(dcs.log()).toEqual(['GET /user', `GET ${REPO_PATH}`, `POST ${REPO_PATH}/pulls`])
  })

  it('asks for a PR from the user branch into the default branch of the repository', async () => {
    await getPrJsonByUserBranch(args('branch-behind', { prBody: 'Notes for Titus' }))

    expect(JSON.parse(createRequest().body)).toEqual({
      base: fixture('repo.json').default_branch,
      head: 'branch-behind',
      title: `Merge branch-behind into master by ${USER}`,
      body: 'Notes for Titus',
    })
  })

  it('uses the userId it is given and skips looking up the user', async () => {
    await getPrJsonByUserBranch(args('branch-behind', { userId: 'someone-else' }))

    expect(dcs.requests('GET', '/user')).toEqual([])
    expect(JSON.parse(createRequest().body).title).toBe('Merge branch-behind into master by someone-else')
  })

  it('sends the token in the Authorization header and never in a URL', async () => {
    await getPrJsonByUserBranch(args('branch-behind'))

    expect(dcs.requests('GET', '/user')[0].headers.authorization).toBe(`Bearer ${TOKEN}`)
    expect(createRequest().headers.authorization).toBe(`Bearer ${TOKEN}`)
    expect(dcs.calls.filter((call) => call.url.includes(TOKEN))).toEqual([])
  })

  it('reads the repository and the PR without a token', async () => {
    await getPrJsonByUserBranch(args('branch-behind'))

    const [repo] = dcs.requests('GET', REPO_PATH)
    const [pull] = dcs.requests('GET', `${REPO_PATH}/pulls/2`)
    expect(repo.headers.authorization).toBeUndefined()
    expect(pull.headers.authorization).toBeUndefined()
  })

  describe('errors', () => {
    it.each([
      ['a branch that does not exist', args('no-such-branch'), 'branch no-such-branch does not exist'],
      ['a repository that does not exist', args('branch-behind', { repo: 'no_such_repo' }), "repository dcs-poc-org/no_such_repo doesn't exist"],
      ['a rejected token', args('branch-behind', { tokenid: 'wrong-token' }), 'invalid token'],
      ['a rejected token when the userId is given', args('branch-behind', { tokenid: 'wrong-token', userId: USER }), 'unknown error'],
    ])('throws for %s', async (name, badArgs, message) => {
      await expect(getPrJsonByUserBranch(badArgs)).rejects.toThrow(message)
    })

    it('throws when DCS cannot say who the token belongs to', async () => {
      dcs.respond('GET', '/user', { status: 500, json: { message: 'internal error' } })

      await expect(getPrJsonByUserBranch(args('branch-behind'))).rejects.toThrow('unknown error')
    })
  })
})

describe('checkFilenameUpdateable', () => {
  beforeEach(() => { installFakeDcs() })

  const check = (branch, filename) => checkFilenameUpdateable({
    server: SERVER, owner: OWNER, repo: REPO, prJson: prFixture(branch), filename,
  })

  it.each([
    ['branch-behind', 'tn_TIT.tsv', true],
    ['branch-behind', 'tn_ZEP.tsv', false],
    ['branch-conflicts', 'tn_TIT.tsv', true],
    ['branch-ahead', 'tn_TIT.tsv', false],
    ['branch-is-same', 'tn_TIT.tsv', false],
  ])('%s with %s: %s', async (branch, filename, expected) => {
    expect(await check(branch, filename)).toBe(expected)
  })
})

describe('getContentsSha', () => {
  let dcs
  beforeEach(() => { dcs = installFakeDcs() })

  const shaOf = (filename, commitSha) =>
    getContentsSha({ server: SERVER, owner: OWNER, repo: REPO, filename, commitSha })

  it('returns the sha of the file at the given commit', async () => {
    const contents = fixture('contents.json')

    expect(await shaOf('tn_TIT.tsv', MERGE_BASE_SHA)).toBe(contents[MERGE_BASE_SHA]['tn_TIT.tsv'].sha)
    expect(await shaOf('tn_TIT.tsv', MASTER_SHA)).toBe(contents[MASTER_SHA]['tn_TIT.tsv'].sha)
  })

  it('returns undefined for a file that is not in the commit', async () => {
    expect(await shaOf('no_such_file.tsv', MASTER_SHA)).toBeUndefined()
  })

  it('returns null when the request fails', async () => {
    dcs.respond('GET', (call) => call.path.includes('/contents/'), new TypeError('Failed to fetch'))

    expect(await shaOf('tn_TIT.tsv', MASTER_SHA)).toBeNull()
  })
})

describe('console output', () => {
  beforeEach(() => { installFakeDcs() })

  it('keeps the access token out of the console', async () => {
    await checkMergeDefaultIntoUserBranch(args('branch-behind', { tokenid: 'wrong-token' }))

    const logged = [...console.error.mock.calls, ...console.log.mock.calls].flat().join(' ')
    expect(logged).not.toContain('wrong-token')
  })

  it.each([
    ['checkMergeDefaultIntoUserBranch', checkMergeDefaultIntoUserBranch, 'branch-behind'],
    ['checkMergeUserIntoDefaultBranch', checkMergeUserIntoDefaultBranch, 'branch-ahead'],
    ['mergeDefaultIntoUserBranch', mergeDefaultIntoUserBranch, 'branch-behind'],
    ['mergeUserIntoDefaultBranch', mergeUserIntoDefaultBranch, 'branch-ahead'],
  ])('%s does not emit debug console.log messages', async (name, fn, branch) => {
    await fn(args(branch, { prDescription: 'Merge description' }))

    expect(console.log).not.toHaveBeenCalled()
  })
})
