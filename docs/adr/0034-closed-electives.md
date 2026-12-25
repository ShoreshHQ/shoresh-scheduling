# 0034. A closed elective is offered at no time (ELECT-4.13)

Date: 2026-12-25. Status: proposed (build choices by the helper and the coordinator; the lock
part is the coordinator's reading of Greg's words, not Greg's own, below).

## Context

A week mark closes an activity or its place for one week (CLOSE-4.2, 4.4). Elective Seats ignored
it: an elective closed that week was still offered, seated and counted at its place. Greg's question
of 2026-12-25 ("if an elective is closed, why does it show at all?") asked for the closure to be
respected.

## Decision

1. **Offered at no time.** An offering whose activity, or its activity's place, is closed in the
   run's week is offered at no elective time: not seated by Assign, not in Move to, not counted at
   its place, not written to a file, not answered to an AI. A seat saved in it is refused. The three
   seat engines are unchanged: the closed offering is simply absent from each time's offerings
   (`closed` on the `electiveTimes` ask; shared cases `seat-rule-125` to `129`).
2. **Closing reseats nobody by itself.** Nothing is saved by a closure or by looking. A draft seat in
   something closed counts for nothing: its camper shows as not placed, and Finalize refuses in
   words that say the elective is closed.
3. **Assign moves only those campers.** Every other seat the run holds is passed to the engine as a
   lock and sent as it is; the campers seated in something closed are seated again by their next
   choices. A camper nothing is open for loses only that seat, never the camper or their choices.
4. **Locks.** A locked seat in something closed is no lock. Its new seat is unlocked and the list of
   who moved says it was locked. This is the coordinator's reading of Greg's words, not Greg's own
   decision; Greg is to be told.
5. **The list of who moved** (camper, from, to or none, time, locked or by hand) is worked out for the
   visit in which Assign ran. It is never stored, so the run has no new fields.
6. **A final run never changes.** It keeps its rosters exactly as finalized, ignoring what is closed
   afterwards, and shows that it is out of date only when a seat of it is in something closed since (one more count where the run is read, for a final run only). Start a new version carries every locked seat as
   before, a locked seat in something closed among them (nothing is lost silently); in the new draft it
   is not placed until Assign.
7. **A held seat is not checked as new.** A seat sent as it already is (one of those held beside the
   closed ones' campers) skips the limit check and the linked-choice check, which a new or changed
   seat still meets; it still counts toward both, so a camper placed newly can never go over a limit.
   Assign also sends what the screen saw closed, and is refused, nothing changed, if that differs
   now (a lock the screen counted may be none).
8. **A second Assign** is Assign as it is today: with nothing left seated in something closed it works
   everyone unlocked out again, which can move others. Not changed here.
9. **Closure is per week and per activity or place**, not per set or per time (Greg's "one time" was
   not taken as a rule).
10. **Query limits.** The week's closures are one more query where they are read. Where the offerings
    and who can take them were two queries they are now one, rooted at the activities, so no request
    reads more.

## Consequences

- A closed elective takes no room at its place in a built week either (piece D: both engines and the
  week editor's checks), as Finalize's own double-booked check already did.
- The made-up camps close Nature Walk's place in a week; tests and walks not about closing take it
  open (`withElectivesOpen`).
