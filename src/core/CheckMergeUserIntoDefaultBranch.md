This demo is a test of checking for a merge of the user branch into the default branch.

Set `tokenid` to your own access token (the README says how to get one on QA). Supply values for `server`, `owner`, `repo` and `userBranch` or use the defaults.

Set `inputsReady = true` when you are ready to check.

```js
import {useState, useEffect} from 'react';
import { checkMergeUserIntoDefaultBranch } from './checkMergeUserIntoDefaultBranch.js';

function Component() {
  const server = "https://qa.door43.org"
  const owner = "dcs-poc-org"
  // Can use: en_tn, en_tn_main_branch
  const repo = "en_tn"
  /* Can use: branch-is-same, branch-behind, 
      branch-ahead, branch-behind-and-ahead, 
      branch-conflicts
  */
  const userBranch = "branch-ahead"
  const tokenid = "YOUR_QA_TOKEN" // replace with your own token, see the README
  // set to true when settings above are ready
  const inputsReady = false 

  const [results, setResults] = useState(null)
  const prDescription = "This is a checkMergeUserIntoDefaultBranch pr description"
  useEffect( () => {
    const doCheck = async () => {
      const _results = await checkMergeUserIntoDefaultBranch(
        {server, owner, repo, userBranch, prDescription, tokenid}
      );
      setResults(_results)
    }

    if ( (server !== "") 
      && (owner !== "") 
      && (repo !== "") 
      && (userBranch !== "") 
      && (tokenid !== "")
      && inputsReady) 
    {
      console.log("All inputs ready")
      doCheck()
    }
  }, [server, owner, repo, userBranch, tokenid, inputsReady])

  return (results?<pre>{JSON.stringify(results,null,4)}</pre>:<>Enter settings and set `inputsReady = true`</>)
}
;

<Component />
```