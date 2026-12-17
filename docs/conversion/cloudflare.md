# Cloudflare part: what is only true there

Citations: see `README.md`. **Not built yet.** Everything here is the plan (P, "The shape" and
step 6); the step-1 reports describe Salesforce only, so nothing below is drawn from built code.

- **The camp's own free Cloudflare account.** Making it and accepting Cloudflare's terms is the
  camp's; for the rehearsal, Greg makes the builders' account and accepts the terms, never an
  agent (P, step 6).
- **Screens:** the core half of every screen (rules, words, door calls, record shape) in plain
  TypeScript, drawn by Cloudflare's own drawing layer: whichever is quickest there (maybe React),
  chosen in step 5 with a small trial (Greg, 2026-12-16; P, "Decided at the stopping point").
- **Back end:** a Worker that answers the screens' calls, running the Rust core as WebAssembly.
- **Records:** kept in a Durable Object. The core still needs its own "two saves clash" guard;
  Salesforce's row locks don't come with it (A:250).
- **Sign-in:** Cloudflare Access, with who may sign in chosen by the camp. Shoresh keeps no
  passwords.
- **Permissions:** the core's roles enforced by the list of allowed people.
- **Saving and opening a camp file.**
- **The connector** reaching it through the same seam (`at`) the families use today (S:96).
- **Status on the menu:** Part, until the protocol says it is Full. A camp may pick it while it is
  Part, with what's missing listed (Greg, 2026-12-13).

Open, not covered by any step-1 report:
- How the screens' Salesforce error shape and record shape map onto a Worker's replies (the
  neutral shapes the core defines first; S:55-56).
- Whether the outside-system doors (`Incoming*`, `Outgoing*`) are offered on Cloudflare at all;
  the plan does not list them.
