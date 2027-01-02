import { runRetryWhen } from '../src/core/runRetryWhen'

describe('runRetryWhen', () => {
  // resolves to the number of times it was called before this call
  const runCount = jest.fn((n) => Promise.resolve(n))
  beforeEach(() => { runCount.mockClear() })

  it('runs once when the result is accepted', async () => {
    const result = await runRetryWhen({ maxRetryCount: 2, predicate: () => false, computation: runCount })

    expect(result).toBe(0)
    expect(runCount).toHaveBeenCalledTimes(1)
  })

  it('stops after maxRetryCount retries and returns the last result', async () => {
    const result = await runRetryWhen({ maxRetryCount: 2, predicate: () => true, computation: runCount })

    expect(result).toBe(2)
    expect(runCount).toHaveBeenCalledTimes(3)
  })

  it('retries until the predicate stops asking for another run', async () => {
    const result = await runRetryWhen({ maxRetryCount: 3, predicate: (n) => n === 0, computation: runCount })

    expect(result).toBe(1)
    expect(runCount).toHaveBeenCalledTimes(2)
  })

  it('runs once with no retries allowed', async () => {
    const result = await runRetryWhen({ maxRetryCount: 0, predicate: () => true, computation: runCount })

    expect(result).toBe(0)
    expect(runCount).toHaveBeenCalledTimes(1)
  })

  it('does not retry a computation that throws', async () => {
    const failing = jest.fn(() => Promise.reject(new Error('boom')))

    await expect(
      runRetryWhen({ maxRetryCount: 3, predicate: () => true, computation: failing })
    ).rejects.toThrow('boom')
    expect(failing).toHaveBeenCalledTimes(1)
  })
})
