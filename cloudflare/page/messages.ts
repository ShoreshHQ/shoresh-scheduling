/** What the page and its background worker say to each other. */
export type ToCore =
  | { readonly module: WebAssembly.Module }
  | { readonly ask: number; readonly request: string };

export type FromCore =
  /** The core is here, and can be asked. */
  | { readonly started: true }
  | {
      readonly heard: number;
      readonly part: number;
      readonly now: string | null;
    }
  | { readonly answered: number; readonly reply: string }
  | { readonly failed: number };
