// Runs `task` on every item, `limit` at a time. After a failure nothing new starts, the tasks
// running finish, and the first error is thrown.
export async function inBatches<T>(items: readonly T[], limit: number, task: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  let failure: { error: unknown } | undefined
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (!failure && next < items.length) {
        try {
          await task(items[next++])
        } catch (error) {
          failure ??= { error }
        }
      }
    })
  )
  if (failure) throw failure.error
}
