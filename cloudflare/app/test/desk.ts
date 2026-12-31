/** Shoresh is walked only at desk sizes: a window narrower than this is refused (Greg: desktop only). */
export const NARROWEST = 768;

/** Throws for a width under NARROWEST, so no walk can picture or test a phone. */
export function deskOnly(width: number): void {
  if (!(width >= NARROWEST)) {
    throw new Error(
      `A walk at ${String(width)} wide was refused: Shoresh is desktop only, ${String(NARROWEST)} wide or more.`
    );
  }
}
