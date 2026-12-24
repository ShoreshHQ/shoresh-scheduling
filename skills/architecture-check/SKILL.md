---
name: architecture-check
description: Step back and look at how one area of Shoresh's code is put together, find where a few deeper pieces could replace many shallow ones, and turn the best finds into small proven changes. Use when the last piece of an area merges, before a large area is moved or rebuilt, when a change needs edits in many places, or when Greg asks for an architecture review.
---

# Architecture check

Built on the `improve-codebase-architecture` skill (mattpocock/skills, MIT), which a person starts by
hand and is asked about as it goes. This version runs without anyone starting it: the coordinator
makes the engineering choices, and Greg decides only what a camp would notice.

It runs beside other work. It stops other work only for a real mistake: a wrong schedule, lost or
exposed data, or a hole in sign-in.

## Steps

1. **Pick one area.** A folder or a flow, not the whole repository. If nobody named one, take the
   place that changes most: `git log --since="6 weeks ago" --name-only --format= origin/main | sort |
   uniq -c | sort -rn | head -40`.
2. **Give it to a fresh reader** who built none of it and changes nothing. They load the
   `codebase-design` and `software-design-philosophy` skills, and read `GLOSSARY.md` if there is one,
   `docs/adr/`, `docs/conversion/convention.md`, `docs/conversion/register.md` and the area's page in
   `docs/`, then the area's code itself.
3. **Follow real work through the code**, such as "a director moves an activity" or "a week is
   built". Note each place where:
   - understanding one thing means opening many small files;
   - a piece's doorway is nearly as complicated as what is behind it;
   - the same rule is written twice, or two pieces must always change together;
   - a mistake could hide between pieces because the tests only reach the inside of each;
   - something is hard to test through its doorway, or slow for a reason of structure.
4. **Try deleting it.** For each suspect piece: would removing it make its callers simpler, or only
   move the mess? Keep only the finds that make the whole simpler.
5. **Write each find up:** the files; the trouble, with a real example; what would change, before and
   after; what gets easier, faster or safer; how it would be proven to give the same answers; its
   size; and Strong, Worth exploring or Speculative. Rank them. Leave out what an ADR already
   settled, unless the trouble is worth reopening it, and say so. "Nothing worth changing" is a good
   answer.
6. **Decide.** The coordinator takes the Strong finds that help the next work, at most three, and
   checks each against the code first. Each becomes its own small change, with the proof any change
   needs. The rest go in `docs/conversion/register.md`, so the next check doesn't find them again.
   A find that changes what a camp sees goes to Greg, as options with a recommendation.
7. **Tell Greg in a few plain sentences:** what was looked at, what is changing and what a camp or
   the work gains, and what was left alone. Offer a visual before-and-after page when a picture would
   say it better.
8. **Measure after.** For each change made: lines, files a typical change touches, speed, and tests'
   running time, before and after. If a change made nothing easier, say so.
