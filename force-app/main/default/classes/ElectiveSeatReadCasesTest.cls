/**
 * The rulebook's seat rules cases for the rules Apex reads records for
 * (rulebook/cases/seatRules/cases.json) passed by today's Apex: what Assign seats' preview counts
 * (AssignSeatsChange; API-1.106), other programs' groups at a place (ElectivePlaceOthers;
 * ELECT-5.13), the places Finalize finds double-booked (ElectivePlaceClashes; ELECT-5.15), what
 * Clear says of seats on an earlier published schedule (ElectiveClearEarlier; ELECT-2.12), and a
 * linked choice's gesture (LinkedChoiceChecks, LinkedChoiceDivisionChecks; ELECT-4.12): the same
 * cases the Rust core passes. Each rule's pure part is given what its reads would give, in memory
 * (ElectiveSeatReadCases and the classes it hands calls to); nothing is saved. Synthetic data only.
 */
@IsTest
private class ElectiveSeatReadCasesTest {
  // Cases from rulebook/cases/seatRules/cases.json (npm run rulebook:apex).
  private static final List<String> CASES = new List<String>{
    '{"id":"seat-rule-057","name":"Nothing there: every seat sent is placed","protocol":["API-1.106"],"ask":{"call":"seatChange","there":[],"sent":[{"camper":"c1","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":"o1"},{"camper":"c2","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":"o1"}]},"reply":{"answer":{"locked":0,"moved":0,"placed":2,"same":0,"takenOut":0}}}',
    '{"id":"seat-rule-058","name":"The same elective stays","protocol":["API-1.106"],"ask":{"call":"seatChange","there":[{"camper":"c1","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":"o1","locked":false}],"sent":[{"camper":"c1","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":"o1"}]},"reply":{"answer":{"locked":0,"moved":0,"placed":0,"same":1,"takenOut":0}}}',
    '{"id":"seat-rule-059","name":"Another elective at the same time is a move","protocol":["API-1.106"],"ask":{"call":"seatChange","there":[{"camper":"c1","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":"o1","locked":false}],"sent":[{"camper":"c1","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":"o2"}]},"reply":{"answer":{"locked":0,"moved":1,"placed":0,"same":0,"takenOut":0}}}',
    '{"id":"seat-rule-060","name":"A seat nothing was sent for is taken out","protocol":["API-1.106"],"ask":{"call":"seatChange","there":[{"camper":"c1","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":"o1","locked":false},{"camper":"c2","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":"o1","locked":false}],"sent":[{"camper":"c1","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":"o1"}]},"reply":{"answer":{"locked":0,"moved":0,"placed":0,"same":1,"takenOut":1}}}',
    '{"id":"seat-rule-061","name":"A seat sent where a locked one is stays with it","protocol":["API-1.106"],"ask":{"call":"seatChange","there":[{"camper":"c1","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":"o1","locked":true}],"sent":[{"camper":"c1","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":"o2"}]},"reply":{"answer":{"locked":1,"moved":0,"placed":0,"same":0,"takenOut":0}}}',
    '{"id":"seat-rule-062","name":"Two locked seats at one camper and time count once","protocol":["API-1.106"],"ask":{"call":"seatChange","there":[{"camper":"c1","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":"o1","locked":true},{"camper":"c1","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":"o2","locked":true},{"camper":"c2","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":"o1","locked":true}],"sent":[]},"reply":{"answer":{"locked":2,"moved":0,"placed":0,"same":0,"takenOut":0}}}',
    '{"id":"seat-rule-063","name":"A second seat sent at a locked time is placed","protocol":["API-1.106"],"ask":{"call":"seatChange","there":[{"camper":"c1","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":"o1","locked":true}],"sent":[{"camper":"c1","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":"o2"},{"camper":"c1","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":"o2"}]},"reply":{"answer":{"locked":1,"moved":0,"placed":1,"same":0,"takenOut":0}}}',
    '{"id":"seat-rule-064","name":"A later unlocked seat at the same time takes the first\'s place","protocol":["API-1.106"],"ask":{"call":"seatChange","there":[{"camper":"c1","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":"o1","locked":false},{"camper":"c1","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":"o2","locked":false}],"sent":[{"camper":"c1","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":"o2"}]},"reply":{"answer":{"locked":0,"moved":0,"placed":0,"same":1,"takenOut":0}}}',
    '{"id":"seat-rule-065","name":"A special day\'s own time is a time","protocol":["API-1.106"],"ask":{"call":"seatChange","there":[{"camper":"c1","day":"2027-07-06","timeBlock":null,"specialBlock":"b2","offering":"o1","locked":false}],"sent":[{"camper":"c1","day":"2027-07-06","timeBlock":null,"specialBlock":"b2","offering":"o1"},{"camper":"c1","day":"2027-07-06","timeBlock":null,"specialBlock":"b3","offering":"o1"}]},"reply":{"answer":{"locked":0,"moved":0,"placed":1,"same":1,"takenOut":0}}}',
    '{"id":"seat-rule-066","name":"Another day is another time","protocol":["API-1.106"],"ask":{"call":"seatChange","there":[{"camper":"c1","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":"o1","locked":false}],"sent":[{"camper":"c1","day":"2027-07-07","timeBlock":"tb1","specialBlock":null,"offering":"o1"}]},"reply":{"answer":{"locked":0,"moved":0,"placed":1,"same":0,"takenOut":1}}}',
    '{"id":"seat-rule-067","name":"A seat of no offering beside one of none stays","protocol":["API-1.106"],"ask":{"call":"seatChange","there":[{"camper":"c1","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":null,"locked":false}],"sent":[{"camper":"c1","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":null},{"camper":"c2","day":"2027-07-06","timeBlock":"tb1","specialBlock":null,"offering":"o1"}]},"reply":{"answer":{"locked":0,"moved":0,"placed":1,"same":1,"takenOut":0}}}',
    '{"id":"seat-rule-068","name":"Another program\'s group at the pool then","protocol":["ELECT-5.13"],"ask":{"call":"othersAt","block":{"start":"09:00","end":"10:00"},"here":[{"place":"p1","groups":1}],"entries":[{"start":"09:00","end":"10:00","groups":1,"place":"p1","names":["Teen swim"]}]},"reply":{"answer":{"places":[{"groups":2,"inUseBy":["Teen swim"],"place":"p1"}]}}}',
    '{"id":"seat-rule-069","name":"Only the places the run\'s bunks use","protocol":["ELECT-5.13"],"ask":{"call":"othersAt","block":{"start":"09:00","end":"10:00"},"here":[{"place":"p1","groups":1}],"entries":[{"start":"09:00","end":"10:00","groups":2,"place":"p2","names":["Archery"]}]},"reply":{"answer":{"places":[{"groups":1,"inUseBy":[],"place":"p1"}]}}}',
    '{"id":"seat-rule-070","name":"Outside the time block counts nothing","protocol":["ELECT-5.13"],"ask":{"call":"othersAt","block":{"start":"09:00","end":"10:00"},"here":[{"place":"p1","groups":1}],"entries":[{"start":"10:00","end":"11:00","groups":1,"place":"p1","names":["Teen swim"]},{"start":"08:00","end":"09:00","groups":1,"place":"p1","names":["Lap swim"]}]},"reply":{"answer":{"places":[{"groups":1,"inUseBy":[],"place":"p1"}]}}}',
    '{"id":"seat-rule-071","name":"The most there at any one moment","protocol":["ELECT-5.13"],"ask":{"call":"othersAt","block":{"start":"09:00","end":"10:00"},"here":[{"place":"p1","groups":1}],"entries":[{"start":"09:00","end":"09:30","groups":2,"place":"p1","names":["Teen swim"]},{"start":"09:30","end":"10:00","groups":1,"place":"p1","names":["Lap swim"]},{"start":"09:15","end":"09:45","groups":1,"place":"p1","names":["Diving"]}]},"reply":{"answer":{"places":[{"groups":4,"inUseBy":["Diving","Lap swim","Teen swim"],"place":"p1"}]}}}',
    '{"id":"seat-rule-072","name":"Overlapping the block\'s edge counts","protocol":["ELECT-5.13"],"ask":{"call":"othersAt","block":{"start":"09:00","end":"10:00"},"here":[{"place":"p1","groups":2}],"entries":[{"start":"08:30","end":"09:10","groups":1,"place":"p1","names":["Teen swim"]}]},"reply":{"answer":{"places":[{"groups":3,"inUseBy":["Teen swim"],"place":"p1"}]}}}',
    '{"id":"seat-rule-073","name":"A time block of no times counts nothing","protocol":["ELECT-5.13"],"ask":{"call":"othersAt","block":{"start":null,"end":"10:00"},"here":[{"place":"p1","groups":1}],"entries":[{"start":"09:00","end":"10:00","groups":1,"place":"p1","names":["Teen swim"]}]},"reply":{"answer":{"places":[{"groups":1,"inUseBy":[],"place":"p1"}]}}}',
    '{"id":"seat-rule-074","name":"A time block that ends where it starts counts nothing","protocol":["ELECT-5.13"],"ask":{"call":"othersAt","block":{"start":"10:00","end":"10:00"},"here":[{"place":"p1","groups":1}],"entries":[{"start":"09:00","end":"11:00","groups":1,"place":"p1","names":["Teen swim"]}]},"reply":{"answer":{"places":[{"groups":1,"inUseBy":[],"place":"p1"}]}}}',
    '{"id":"seat-rule-075","name":"An entry of no clock time counts nothing","protocol":["ELECT-5.13"],"ask":{"call":"othersAt","block":{"start":"09:00","end":"10:00"},"here":[{"place":"p1","groups":1}],"entries":[{"start":"nine","end":"10:00","groups":1,"place":"p1","names":["Teen swim"]},{"start":"9:15 AM","end":"9:45","groups":1,"place":"p1","names":["Diving"]}]},"reply":{"answer":{"places":[{"groups":2,"inUseBy":["Diving"],"place":"p1"}]}}}',
    '{"id":"seat-rule-076","name":"Names said once, in order","protocol":["ELECT-5.13"],"ask":{"call":"othersAt","block":{"start":"09:00","end":"10:00"},"here":[{"place":"p2","groups":1},{"place":"p1","groups":1}],"entries":[{"start":"09:00","end":"10:00","groups":1,"place":"p1","names":["Teen swim","Archery"]},{"start":"09:00","end":"10:00","groups":1,"place":"p1","names":["Archery"]}]},"reply":{"answer":{"places":[{"groups":3,"inUseBy":["Archery","Teen swim"],"place":"p1"},{"groups":1,"inUseBy":[],"place":"p2"}]}}}',
    '{"id":"seat-rule-077","name":"Two groups at a place one fits","protocol":["ELECT-5.15"],"ask":{"call":"placeClashes","periods":[{"day":"2027-07-06","block":"tb1"}],"groups":[{"day":"2027-07-06","block":"tb1","place":"p1"},{"day":"2027-07-06","block":"tb1","place":"p1"}],"places":[{"id":"p1","name":"Pool","fit":1}]},"reply":{"answer":{"over":[{"block":"tb1","day":"2027-07-06","place":"p1"}]}}}',
    '{"id":"seat-rule-078","name":"As many as fit is fine","protocol":["ELECT-5.15"],"ask":{"call":"placeClashes","periods":[{"day":"2027-07-06","block":"tb1"}],"groups":[{"day":"2027-07-06","block":"tb1","place":"p1"},{"day":"2027-07-06","block":"tb1","place":"p1"}],"places":[{"id":"p1","name":"Pool","fit":2}]},"reply":{"answer":{"over":[]}}}',
    '{"id":"seat-rule-079","name":"Blank or under 1 fits one","protocol":["ELECT-5.15"],"ask":{"call":"placeClashes","periods":[{"day":"2027-07-06","block":"tb1"}],"groups":[{"day":"2027-07-06","block":"tb1","place":"p1"},{"day":"2027-07-06","block":"tb1","place":"p1"},{"day":"2027-07-06","block":"tb1","place":"p2"},{"day":"2027-07-06","block":"tb1","place":"p2"}],"places":[{"id":"p1","name":"Pool","fit":null},{"id":"p2","name":"Field","fit":0}]},"reply":{"answer":{"over":[{"block":"tb1","day":"2027-07-06","place":"p2"},{"block":"tb1","day":"2027-07-06","place":"p1"}]}}}',
    '{"id":"seat-rule-080","name":"A fraction of a group doesn\'t fit","protocol":["ELECT-5.15"],"ask":{"call":"placeClashes","periods":[{"day":"2027-07-06","block":"tb1"}],"groups":[{"day":"2027-07-06","block":"tb1","place":"p1"},{"day":"2027-07-06","block":"tb1","place":"p1"},{"day":"2027-07-06","block":"tb1","place":"p1"}],"places":[{"id":"p1","name":"Pool","fit":2.5}]},"reply":{"answer":{"over":[{"block":"tb1","day":"2027-07-06","place":"p1"}]}}}',
    '{"id":"seat-rule-081","name":"A group of no place counts nowhere","protocol":["ELECT-5.15"],"ask":{"call":"placeClashes","periods":[{"day":"2027-07-06","block":"tb1"}],"groups":[{"day":"2027-07-06","block":"tb1","place":null},{"day":"2027-07-06","block":"tb1","place":null},{"day":"2027-07-06","block":"tb1","place":"p1"}],"places":[{"id":"p1","name":"Pool","fit":1}]},"reply":{"answer":{"over":[]}}}',
    '{"id":"seat-rule-082","name":"Only the set\'s times are looked at","protocol":["ELECT-5.15"],"ask":{"call":"placeClashes","periods":[{"day":"2027-07-06","block":"tb1"}],"groups":[{"day":"2027-07-06","block":"tb2","place":"p1"},{"day":"2027-07-06","block":"tb2","place":"p1"}],"places":[{"id":"p1","name":"Pool","fit":1}]},"reply":{"answer":{"over":[]}}}',
    '{"id":"seat-rule-083","name":"By name, then in the order of the week","protocol":["ELECT-5.15"],"ask":{"call":"placeClashes","periods":[{"day":"2027-07-07","block":"tb1"},{"day":"2027-07-06","block":"tb1"},{"day":"2027-07-06","block":"tb1"}],"groups":[{"day":"2027-07-06","block":"tb1","place":"p2"},{"day":"2027-07-06","block":"tb1","place":"p2"},{"day":"2027-07-06","block":"tb1","place":"p1"},{"day":"2027-07-06","block":"tb1","place":"p1"},{"day":"2027-07-07","block":"tb1","place":"p1"},{"day":"2027-07-07","block":"tb1","place":"p1"}],"places":[{"id":"p1","name":"Pool","fit":1},{"id":"p2","name":"Archery range","fit":1}]},"reply":{"answer":{"over":[{"block":"tb1","day":"2027-07-07","place":"p1"},{"block":"tb1","day":"2027-07-06","place":"p2"},{"block":"tb1","day":"2027-07-06","place":"p1"}]}}}',
    '{"id":"seat-rule-084","name":"A place not read isn\'t said","protocol":["ELECT-5.15"],"ask":{"call":"placeClashes","periods":[{"day":"2027-07-06","block":"tb1"}],"groups":[{"day":"2027-07-06","block":"tb1","place":"p1"},{"day":"2027-07-06","block":"tb1","place":"p1"}],"places":[]},"reply":{"answer":{"over":[]}}}',
    '{"id":"seat-rule-085","name":"Two places of one name, by id","protocol":["ELECT-5.15"],"ask":{"call":"placeClashes","periods":[{"day":"2027-07-06","block":"tb1"}],"groups":[{"day":"2027-07-06","block":"tb1","place":"p2"},{"day":"2027-07-06","block":"tb1","place":"p2"},{"day":"2027-07-06","block":"tb1","place":"p1"},{"day":"2027-07-06","block":"tb1","place":"p1"}],"places":[{"id":"p2","name":"Pool","fit":1},{"id":"p1","name":"Pool","fit":1}]},"reply":{"answer":{"over":[{"block":"tb1","day":"2027-07-06","place":"p1"},{"block":"tb1","day":"2027-07-06","place":"p2"}]}}}',
    '{"id":"seat-rule-086","name":"Built and published: unpublish, publish again","protocol":["ELECT-2.12"],"ask":{"call":"clearEarlier","runs":[{"name":"Chugim · Week 1","stillWorkedOn":true,"earlier":true,"week":"w1","program":"pr1"}],"schedules":[{"week":"w1","program":"pr1","hasDraft":true,"hasPublished":true}],"programs":[{"id":"pr1","name":"Main"}]},"reply":{"answer":{"earlier":[{"build":false,"program":null,"runs":["Chugim · Week 1"],"unpublish":true,"week":"w1"}]}}}',
    '{"id":"seat-rule-087","name":"Built, nothing published: publish","protocol":["ELECT-2.12"],"ask":{"call":"clearEarlier","runs":[{"name":"Chugim · Week 1","stillWorkedOn":true,"earlier":true,"week":"w1","program":"pr1"}],"schedules":[{"week":"w1","program":"pr1","hasDraft":true,"hasPublished":false}],"programs":[{"id":"pr1","name":"Main"}]},"reply":{"answer":{"earlier":[{"build":false,"program":null,"runs":["Chugim · Week 1"],"unpublish":false,"week":"w1"}]}}}',
    '{"id":"seat-rule-088","name":"Not built: build first","protocol":["ELECT-2.12"],"ask":{"call":"clearEarlier","runs":[{"name":"Chugim · Week 1","stillWorkedOn":true,"earlier":true,"week":"w1","program":"pr1"}],"schedules":[{"week":"w1","program":"pr1","hasDraft":false,"hasPublished":true}],"programs":[{"id":"pr1","name":"Main"}]},"reply":{"answer":{"earlier":[{"build":true,"program":null,"runs":["Chugim · Week 1"],"unpublish":true,"week":"w1"}]}}}',
    '{"id":"seat-rule-089","name":"Only runs still being worked on, on an earlier published schedule","protocol":["ELECT-2.12"],"ask":{"call":"clearEarlier","runs":[{"name":"A","stillWorkedOn":false,"earlier":true,"week":"w1","program":"pr1"},{"name":"B","stillWorkedOn":true,"earlier":false,"week":"w1","program":"pr1"},{"name":"C","stillWorkedOn":false,"earlier":false,"week":"w1","program":"pr1"},{"name":"E","stillWorkedOn":true,"earlier":true,"week":"w1","program":"pr1"}],"schedules":[],"programs":[]},"reply":{"answer":{"earlier":[{"build":true,"program":null,"runs":["E"],"unpublish":false,"week":"w1"}]}}}',
    '{"id":"seat-rule-090","name":"By week and program, in the order of their first run","protocol":["ELECT-2.12"],"ask":{"call":"clearEarlier","runs":[{"name":"B","stillWorkedOn":true,"earlier":true,"week":"w2","program":"pr1"},{"name":"A","stillWorkedOn":true,"earlier":true,"week":"w1","program":"pr2"},{"name":"C","stillWorkedOn":true,"earlier":true,"week":"w2","program":"pr1"},{"name":"D","stillWorkedOn":true,"earlier":true,"week":"w1","program":"pr1"}],"schedules":[{"week":"w1","program":"pr2","hasDraft":true,"hasPublished":false},{"week":"w2","program":"pr1","hasDraft":false,"hasPublished":true}],"programs":[{"id":"pr1","name":"Main"},{"id":"pr2","name":"Teens"}]},"reply":{"answer":{"earlier":[{"build":true,"program":"Main","runs":["B","C"],"unpublish":true,"week":"w2"},{"build":false,"program":"Teens","runs":["A"],"unpublish":false,"week":"w1"},{"build":true,"program":"Main","runs":["D"],"unpublish":false,"week":"w1"}]}}}',
    '{"id":"seat-rule-091","name":"Two rows of one week and program are read together","protocol":["ELECT-2.12"],"ask":{"call":"clearEarlier","runs":[{"name":"A","stillWorkedOn":true,"earlier":true,"week":"w1","program":"pr1"}],"schedules":[{"week":"w1","program":"pr1","hasDraft":true,"hasPublished":false},{"week":"w1","program":"pr1","hasDraft":false,"hasPublished":true},{"week":"w1","program":"pr1","hasDraft":false,"hasPublished":false}],"programs":[{"id":"pr1","name":"Main"}]},"reply":{"answer":{"earlier":[{"build":false,"program":null,"runs":["A"],"unpublish":true,"week":"w1"}]}}}',
    '{"id":"seat-rule-092","name":"A program another week\'s run has isn\'t this one\'s","protocol":["ELECT-2.12"],"ask":{"call":"clearEarlier","runs":[{"name":"A","stillWorkedOn":true,"earlier":true,"week":"w1","program":"pr1"}],"schedules":[{"week":"w1","program":"pr2","hasDraft":true,"hasPublished":false}],"programs":[{"id":"pr1","name":"Main"},{"id":"pr2","name":"Teens"}]},"reply":{"answer":{"earlier":[{"build":true,"program":"Main","runs":["A"],"unpublish":false,"week":"w1"}]}}}',
    '{"id":"seat-rule-093","name":"A name of 80 is fine, spaces round it aside","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":"  aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  ","appliesTo":null,"choice":null,"seenPeriods":[],"periodsOn":[],"divisionsOn":[],"divisionsOff":[],"placed":{"complete":true,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[]},"reply":{"answer":{"ok":true}}}',
    '{"id":"seat-rule-094","name":"A name over 80 is refused","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":"  bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","appliesTo":null,"choice":null,"seenPeriods":[],"periodsOn":[],"divisionsOn":[],"divisionsOff":[],"placed":{"complete":true,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[]},"reply":{"failure":{"kind":"refused","problem":{"says":"nameTooLong"}}},"says":"\\"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb…\\" is longer than 80 characters. Nothing was changed."}',
    '{"id":"seat-rule-095","name":"A period where the set sits","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":null,"appliesTo":null,"choice":null,"seenPeriods":[],"periodsOn":[{"weekday":"Monday","block":"tb1"}],"divisionsOn":[],"divisionsOff":[],"placed":{"complete":true,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[]},"reply":{"answer":{"ok":true}}}',
    '{"id":"seat-rule-096","name":"A period where the set doesn\'t sit","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":null,"appliesTo":null,"choice":null,"seenPeriods":[],"periodsOn":[{"weekday":"Friday","block":"tb1"}],"divisionsOn":[],"divisionsOff":[],"placed":{"complete":true,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[]},"reply":{"failure":{"kind":"refused","problem":{"complete":true,"period":{"block":"tb1","weekday":"Friday"},"says":"periodNotThere"}}},"says":"Chugim isn\'t at Friday on any schedule. Nothing was changed."}',
    '{"id":"seat-rule-097","name":"A weekday is matched with its capitals","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":null,"appliesTo":null,"choice":null,"seenPeriods":[],"periodsOn":[{"weekday":"monday","block":"tb1"}],"divisionsOn":[],"divisionsOff":[],"placed":{"complete":true,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[]},"reply":{"failure":{"kind":"refused","problem":{"complete":true,"period":{"block":"tb1","weekday":"monday"},"says":"periodNotThere"}}},"says":"Chugim isn\'t at monday on any schedule. Nothing was changed."}',
    '{"id":"seat-rule-098","name":"Not every schedule read is said","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":null,"appliesTo":null,"choice":null,"seenPeriods":[],"periodsOn":[{"weekday":"Friday","block":"tb1"}],"divisionsOn":[],"divisionsOff":[],"placed":{"complete":false,"cells":[]},"divisions":[]},"reply":{"failure":{"kind":"refused","problem":{"complete":false,"period":{"block":"tb1","weekday":"Friday"},"says":"periodNotThere"}}},"says":"Chugim isn\'t at Friday on any schedule. Not every schedule could be read, so some places Chugim sits may be missing. Nothing was changed."}',
    '{"id":"seat-rule-099","name":"A period it holds already","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":null,"appliesTo":null,"choice":{"name":"Swim pair","appliesTo":"OnlyThese","periods":[{"weekday":"Tuesday","block":"tb1"}],"divisions":["d2"]},"seenPeriods":[],"periodsOn":[{"weekday":"Tuesday","block":"tb1"}],"divisionsOn":[],"divisionsOff":[],"placed":{"complete":true,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[]},"reply":{"answer":{"ok":true}}}',
    '{"id":"seat-rule-100","name":"A period it was seen holding","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":null,"appliesTo":null,"choice":{"name":"Swim pair","appliesTo":"OnlyThese","periods":[{"weekday":"Tuesday","block":"tb1"}],"divisions":["d2"]},"seenPeriods":[{"weekday":"Thursday","block":"tb1"}],"periodsOn":[{"weekday":"Thursday","block":"tb1"}],"divisionsOn":[],"divisionsOff":[],"placed":{"complete":true,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[]},"reply":{"answer":{"ok":true}}}',
    '{"id":"seat-rule-101","name":"Seen periods only of a linked choice there is","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":null,"appliesTo":null,"choice":null,"seenPeriods":[{"weekday":"Thursday","block":"tb1"}],"periodsOn":[{"weekday":"Thursday","block":"tb1"}],"divisionsOn":[],"divisionsOff":[],"placed":{"complete":true,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[]},"reply":{"failure":{"kind":"refused","problem":{"complete":true,"period":{"block":"tb1","weekday":"Thursday"},"says":"periodNotThere"}}},"says":"Chugim isn\'t at Thursday on any schedule. Nothing was changed."}',
    '{"id":"seat-rule-102","name":"Unticking a period is never refused","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":null,"appliesTo":null,"choice":{"name":"Swim pair","appliesTo":"OnlyThese","periods":[{"weekday":"Tuesday","block":"tb1"}],"divisions":["d2"]},"seenPeriods":[],"periodsOn":[],"divisionsOn":[],"divisionsOff":[],"placed":{"complete":true,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[],"periodsOff":[{"weekday":"Friday","block":"tb1"}]},"reply":{"answer":{"ok":true}}}',
    '{"id":"seat-rule-103","name":"A new one applies to All: no division","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":null,"appliesTo":null,"choice":null,"seenPeriods":[],"periodsOn":[],"divisionsOn":["d1"],"divisionsOff":[],"placed":{"complete":true,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[]},"reply":{"failure":{"kind":"refused","problem":{"says":"divisionsWhileAll"}}},"says":"It applies to All, so it names no divisions. Nothing was changed."}',
    '{"id":"seat-rule-104","name":"Unticking a division while All","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":null,"appliesTo":null,"choice":{"name":"Swim pair","appliesTo":"All","periods":[{"weekday":"Tuesday","block":"tb1"}],"divisions":["d2"]},"seenPeriods":[],"periodsOn":[],"divisionsOn":[],"divisionsOff":["d2"],"placed":{"complete":true,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[]},"reply":{"failure":{"kind":"refused","problem":{"says":"divisionsWhileAll"}}},"says":"\\"Swim pair\\" applies to All, so it names no divisions. Nothing was changed."}',
    '{"id":"seat-rule-105","name":"Changed to All with a division ticked","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":null,"appliesTo":"all","choice":{"name":"Swim pair","appliesTo":"OnlyThese","periods":[{"weekday":"Tuesday","block":"tb1"}],"divisions":["d2"]},"seenPeriods":[],"periodsOn":[],"divisionsOn":["d1"],"divisionsOff":[],"placed":{"complete":true,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[]},"reply":{"failure":{"kind":"refused","problem":{"says":"divisionsWhileAll"}}},"says":"\\"Swim pair\\" applies to All, so it names no divisions. Nothing was changed."}',
    '{"id":"seat-rule-106","name":"A division where the set sits","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":null,"appliesTo":"OnlyThese","choice":null,"seenPeriods":[],"periodsOn":[],"divisionsOn":["d1"],"divisionsOff":[],"placed":{"complete":true,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[{"id":"d1","name":"Seniors","season":"s1","noDivision":false}]},"reply":{"answer":{"ok":true}}}',
    '{"id":"seat-rule-107","name":"A division where the set doesn\'t sit","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":null,"appliesTo":"OnlyThese","choice":null,"seenPeriods":[],"periodsOn":[],"divisionsOn":["d3"],"divisionsOff":[],"placed":{"complete":true,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[{"id":"d3","name":"Juniors","season":"s1","noDivision":false}]},"reply":{"failure":{"kind":"refused","problem":{"complete":true,"division":"d3","says":"divisionNotThere"}}},"says":"Chugim has no division \\"Juniors\\" to choose here. Nothing was changed."}',
    '{"id":"seat-rule-108","name":"Any of the season\'s when the set sits nowhere","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":null,"appliesTo":"AllExcept","choice":null,"seenPeriods":[],"periodsOn":[],"divisionsOn":["d3"],"divisionsOff":[],"placed":{"complete":true,"cells":[]},"divisions":[{"id":"d3","name":"Juniors","season":"s1","noDivision":false}]},"reply":{"answer":{"ok":true}}}',
    '{"id":"seat-rule-109","name":"Another season\'s division","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":null,"appliesTo":"OnlyThese","choice":null,"seenPeriods":[],"periodsOn":[],"divisionsOn":["d1"],"divisionsOff":[],"placed":{"complete":true,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[{"id":"d1","name":"Seniors","season":"s2","noDivision":false}]},"reply":{"failure":{"kind":"refused","problem":{"complete":true,"division":"d1","says":"divisionNotThere"}}},"says":"Chugim has no division \\"Seniors\\" to choose here. Nothing was changed."}',
    '{"id":"seat-rule-110","name":"A holding record is no division","protocol":["ELECT-4.12","DIV-1.1"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":null,"appliesTo":"OnlyThese","choice":null,"seenPeriods":[],"periodsOn":[],"divisionsOn":["d1"],"divisionsOff":[],"placed":{"complete":true,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[{"id":"d1","name":"No division","season":"s1","noDivision":true}]},"reply":{"failure":{"kind":"refused","problem":{"complete":true,"division":"d1","says":"divisionNotThere"}}},"says":"Chugim has no division \\"No division\\" to choose here. Nothing was changed."}',
    '{"id":"seat-rule-111","name":"A division not read","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":null,"appliesTo":"OnlyThese","choice":null,"seenPeriods":[],"periodsOn":[],"divisionsOn":["d1"],"divisionsOff":[],"placed":{"complete":true,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[]},"reply":{"failure":{"kind":"refused","problem":{"complete":true,"division":"d1","says":"divisionNotThere"}}},"says":"Chugim has no division to choose here. Nothing was changed."}',
    '{"id":"seat-rule-112","name":"A division it names already","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":null,"appliesTo":null,"choice":{"name":"Swim pair","appliesTo":"OnlyThese","periods":[{"weekday":"Tuesday","block":"tb1"}],"divisions":["d2"]},"seenPeriods":[],"periodsOn":[],"divisionsOn":["d2"],"divisionsOff":[],"placed":{"complete":true,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[]},"reply":{"answer":{"ok":true}}}',
    '{"id":"seat-rule-113","name":"Unticking a division is never refused","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":null,"appliesTo":null,"choice":{"name":"Swim pair","appliesTo":"OnlyThese","periods":[{"weekday":"Tuesday","block":"tb1"}],"divisions":["d2"]},"seenPeriods":[],"periodsOn":[],"divisionsOn":[],"divisionsOff":["d9"],"placed":{"complete":true,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[]},"reply":{"answer":{"ok":true}}}',
    '{"id":"seat-rule-114","name":"Periods checked before divisions","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":null,"appliesTo":"OnlyThese","choice":null,"seenPeriods":[],"periodsOn":[{"weekday":"Friday","block":"tb1"}],"divisionsOn":["d3"],"divisionsOff":[],"placed":{"complete":true,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[]},"reply":{"failure":{"kind":"refused","problem":{"complete":true,"period":{"block":"tb1","weekday":"Friday"},"says":"periodNotThere"}}},"says":"Chugim isn\'t at Friday on any schedule. Nothing was changed."}',
    '{"id":"seat-rule-115","name":"A special day\'s time block alone is its time","protocol":["API-1.106"],"ask":{"call":"seatChange","there":[{"camper":"c1","day":"2027-07-06","timeBlock":null,"specialBlock":"b2","offering":"o1","locked":false}],"sent":[{"camper":"c1","day":"2027-07-06","timeBlock":null,"specialBlock":"b3","offering":"o1"}]},"reply":{"answer":{"locked":0,"moved":0,"placed":1,"same":0,"takenOut":1}}}',
    '{"id":"seat-rule-116","name":"Under 1 that fit is 1, not 0","protocol":["ELECT-5.15"],"ask":{"call":"placeClashes","periods":[{"day":"2027-07-06","block":"tb1"}],"groups":[{"day":"2027-07-06","block":"tb1","place":"p1"}],"places":[{"id":"p1","name":"Pool","fit":0.5}]},"reply":{"answer":{"over":[]}}}',
    '{"id":"seat-rule-117","name":"A name of 80 between tabs is fine","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":"\\tcccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc\\t","appliesTo":null,"choice":null,"seenPeriods":[],"periodsOn":[],"divisionsOn":[],"divisionsOff":[],"placed":{"complete":true,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[]},"reply":{"answer":{"ok":true}}}',
    '{"id":"seat-rule-118","name":"An emoji and 79 letters are over 80","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":"🏊ddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","appliesTo":null,"choice":null,"seenPeriods":[],"periodsOn":[],"divisionsOn":[],"divisionsOff":[],"placed":{"complete":true,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[]},"reply":{"failure":{"kind":"refused","problem":{"says":"nameTooLong"}}},"says":"\\"🏊dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd…\\" is longer than 80 characters. Nothing was changed."}',
    '{"id":"seat-rule-119","name":"A division not there, when not every schedule was read","protocol":["ELECT-4.12"],"ask":{"call":"linkedChoiceEdit","set":{"name":"Chugim","season":"s1"},"name":null,"appliesTo":"OnlyThese","choice":null,"seenPeriods":[],"periodsOn":[],"divisionsOn":["d3"],"divisionsOff":[],"placed":{"complete":false,"cells":[{"weekday":"Monday","block":"tb1","divisions":["d1"]}]},"divisions":[{"id":"d3","name":"Juniors","season":"s1","noDivision":false}]},"reply":{"failure":{"kind":"refused","problem":{"complete":false,"division":"d3","says":"divisionNotThere"}}},"says":"Chugim has no division \\"Juniors\\" to choose here. Not every schedule could be read, so some places Chugim sits may be missing. Nothing was changed."}'
  };
  // End of the cases.

  /**
   * The core's name for the problem Apex refused with, by the sentence it said; a refusal not
   * listed here is named as such, so its case fails until it is.
   */
  private static String problemOf(String said) {
    if (said.contains(' characters. Nothing was changed.')) {
      return 'nameTooLong';
    }
    if (said.contains(' applies to All, so it names no ')) {
      return 'divisionsWhileAll';
    }
    if (said.contains(' on any schedule.')) {
      return 'periodNotThere';
    }
    if (said.contains(' to choose here.')) {
      return 'divisionNotThere';
    }
    return 'unlisted refusal: ' + said;
  }

  /** Passes each case of the call through Apex; how many there were. */
  private static Integer passes(String call) {
    List<Map<String, Object>> cases = RulebookCases.read(
      RulebookCases.ofCalls(CASES, new Set<String>{ call })
    );
    for (Map<String, Object> testCase : cases) {
      Map<String, Object> reply;
      try {
        reply = new Map<String, Object>{
          'answer' => new ElectiveSeatReadCases(
              (Map<String, Object>) testCase.get('ask')
            )
            .answer()
        };
      } catch (SchedulingException e) {
        // A refusal: the sentence a person sees today, and the core's kind of problem.
        Assert.areEqual(
          testCase.get('says'),
          e.getMessage(),
          (String) testCase.get('id')
        );
        // What the refusal names (a linked choice's period or division), as the core says it.
        Map<String, Object> problem = LinkedChoiceEditCases.lastAbout == null
          ? new Map<String, Object>()
          : new Map<String, Object>(LinkedChoiceEditCases.lastAbout);
        problem.put('says', problemOf(e.getMessage()));
        reply = new Map<String, Object>{
          'failure' => new Map<String, Object>{
            'kind' => 'refused',
            'problem' => problem
          }
        };
      }
      RulebookCases.assertReply(testCase, reply);
    }
    return cases.size();
  }

  // API-1.106
  @IsTest
  static void seatChangesPassTheRulebooksCases() {
    Assert.isTrue(passes('seatChange') > 0, 'no seatChange case');
  }

  // ELECT-5.13
  @IsTest
  static void othersAtPassTheRulebooksCases() {
    Assert.isTrue(passes('othersAt') > 0, 'no othersAt case');
  }

  // ELECT-5.15
  @IsTest
  static void placeClashesPassTheRulebooksCases() {
    Assert.isTrue(passes('placeClashes') > 0, 'no placeClashes case');
  }

  // ELECT-2.12
  @IsTest
  static void clearEarlierPassesTheRulebooksCases() {
    Assert.isTrue(passes('clearEarlier') > 0, 'no clearEarlier case');
  }

  // ELECT-4.12
  @IsTest
  static void linkedChoiceEditsPassTheRulebooksCases() {
    Assert.isTrue(passes('linkedChoiceEdit') > 0, 'no linkedChoiceEdit case');
  }

  // ELECT-2.12: Salesforce's own values as Apex compares them, which the core never sees (the
  // part sends stillWorkedOn and earlier): a run's status and its schedule's ignore capitals; the
  // weeks' schedules' statuses don't.
  @IsTest
  static void clearEarlierReadsStatusesAsApexDoes() {
    Id week = Id.valueOf(
      Week__c.SObjectType.getDescribe(SObjectDescribeOptions.DEFERRED)
        .getKeyPrefix() + '000000000001'
    );
    Map<String, Object> run = new Map<String, Object>{
      'Name' => 'Chugim · Week 1',
      PackageSchema.queryName(ElectiveRun__c.Status__c) => 'committed',
      PackageSchema.queryName(ElectiveRun__c.Week__c) => week,
      ElectiveRun__c.Schedule__c.getDescribe()
        .getRelationshipName() => new Map<String, Object>{
        'attributes' => new Map<String, Object>{
          'type' => PackageSchema.queryName(Schedule__c.SObjectType)
        },
        PackageSchema.queryName(Schedule__c.Status__c) => 'version',
        PackageSchema.queryName(
          Schedule__c.PublishedAt__c
        ) => Datetime.newInstanceGmt(2027, 6, 1)
      }
    };
    List<ElectiveClearEarlier.Earlier> found = ElectiveClearEarlier.earlierOf(
      (List<ElectiveRun__c>) JSON.deserialize(
        JSON.serialize(new List<Object>{ run }),
        List<ElectiveRun__c>.class
      ),
      ElectiveClearEarlier.statusesOf(
        new List<Schedule__c>{
          new Schedule__c(Week__c = week, Status__c = 'draft'),
          new Schedule__c(Week__c = week, Status__c = 'published')
        }
      ),
      new Map<Id, String>()
    );
    Assert.areEqual(
      1,
      found.size(),
      'a run still being worked on, on an earlier schedule'
    );
    Assert.isTrue(found[0].build, 'a draft in other capitals is none');
    Assert.isFalse(found[0].unpublish, 'nor is a published one');
  }
}
