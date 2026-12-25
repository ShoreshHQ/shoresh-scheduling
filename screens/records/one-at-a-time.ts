/**
 * Work done one piece at a time, in the order it was asked for. A tab's saves wait for the core
 * between looking at what is kept and keeping what they make of it, so two of them at once could
 * each keep its own over the other's.
 */
export type InTurn = <T>(work: () => Promise<T>) => Promise<T>;

export function oneAtATime(): InTurn {
  let last: Promise<unknown> = Promise.resolve();
  return (work) => {
    const mine = last.then(work);
    // One that failed is its own caller's to hear about: the next still has its turn.
    last = mine.catch(() => undefined);
    return mine;
  };
}
