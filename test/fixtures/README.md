# Test fixtures

These files are DCS API responses for the test repository `dcs-poc-org/en_tn` on
`qa.door43.org`. `test/helpers/fakeDcs.js` serves them in place of the real server.

## The branches

Master is at `2d137737`. It changed `tn_TIT.tsv` after the other branches were cut
from `3a02625a`, and left `tn_ZEP.tsv` alone.

| Branch | PR | State |
| --- | --- | --- |
| `branch-is-same` | 4 | same commit as master |
| `branch-behind` | 2 | still at `3a02625a` |
| `branch-ahead` | 1 | one commit on top of master |
| `branch-behind-and-ahead` | 5 | one commit on top of `3a02625a`, merges cleanly |
| `branch-conflicts` | 3 | one commit on top of `3a02625a`, conflicts in `tn_TIT.tsv` |

## Where each file came from

Recorded from QA on 2027-01-02 with unauthenticated GET requests, then trimmed:

- `pulls/branch-ahead.json`, `pulls/branch-behind.json` and `pulls/branch-conflicts.json`
  are PRs 1, 2 and 3. The `user` and `repo` objects and other fields the library does
  not read were dropped. `state` was changed from `closed` to `open`, and the user
  name in the title to `test-user`.
- `repo.json` and `contents.json` keep only a few fields of each response.
- `errors.json`: `notFound`, `fileNotFound` and `tokenRequired` are the bodies QA
  sent for a missing repository, a missing file and a request with no token.

Written by hand, because recording them needs a token or a new PR:

- `pulls/branch-is-same.json` and `pulls/branch-behind-and-ahead.json`. The SHAs are
  the real branch tips. `mergeable`, `status`, `number` and `id` are assumed. A local
  three-way merge of `tn_TIT.tsv` confirmed that `branch-behind-and-ahead` merges
  cleanly.
- `errors.json`: `pullRequestAlreadyExists` follows the example message in
  `src/core/common.js`.
- `user.json`.

The bodies the fake returns for update, merge and server errors are also made up.
The library reads only the status and `message` from those.
