export const SMALL_WORDS: ReadonlySet<string>;
/** Each word of `words` that breaks the rule; empty when none does. */
export function wordingProblems(words: string): string[];
export function isEachWordCapitalized(words: string): boolean;
/** `words` as the rule would write them. */
export function wordingSuggestion(words: string): string;
