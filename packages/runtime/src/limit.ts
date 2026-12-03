/** Reads and listings in flight at once, so the extension host is not flooded. */
export const FILE_CONCURRENCY = 8;

/** Runs tasks with at most `max` of them in flight. Tasks start in the order they are given. */
export function limiter(max: number): <T>(task: () => PromiseLike<T>) => Promise<T> {
  let active = 0;
  const waiting: Array<() => void> = [];
  return async (task) => {
    if (active < max) active++;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}
