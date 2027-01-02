import { uninstallFakeDcs } from './fakeDcs'

// Until a test installs the fake DCS, any fetch throws instead of reaching a server.
uninstallFakeDcs()

beforeEach(() => {
  // the library logs every PR it reads; keep that out of the test output
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
  const dcs = uninstallFakeDcs()
  // a request the fake has no route for means the library asked for something new
  if (dcs) expect(dcs.unhandled).toEqual([])
})
