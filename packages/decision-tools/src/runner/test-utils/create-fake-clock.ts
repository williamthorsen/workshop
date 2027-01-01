/** Creates a clock whose `sleep` advances `now` at once, so that timed loops run without waiting. */
export function createFakeClock(start = Date.UTC(2027, 0, 1)): FakeClock {
  let time = start;
  return {
    now: () => new Date(time),
    sleep: (ms) => {
      time += ms;
      return Promise.resolve();
    },
  };
}

/** A clock for tests: the current time and a sleep that advances it. */
export interface FakeClock {
  readonly now: () => Date;
  readonly sleep: (ms: number) => Promise<void>;
}
