/**
 * The rulebook's seat rules cases (rulebook/cases/seatRules/cases.json) passed by today's Apex:
 * an offering's seat limit and free seats (ElectiveSeatCounts.limitOf, ElectiveSeatTally
 * .freeSeats; ELECT-4.1, 4.4), the set's elective times and what each offers (ElectiveTimes with
 * ElectiveOpenness; ELECT-4.10, 5.14) and campers counted at each (ElectiveSeatCounts;
 * ELECT-4.11): the same cases the Rust core passes. Nothing is saved: records are made in memory
 * with made-up Ids, given in the order of the case's own ids so every sort comes out the same,
 * and the answer is written back in the case's ids. Synthetic data only.
 */
@IsTest
private class ElectiveSeatRulesCasesTest {
  // Cases from rulebook/cases/seatRules/cases.json (npm run rulebook:apex).
  private static final List<String> CASES = new List<String>{
    '{"id":"seat-rule-001","name":"Room for everyone","protocol":["ELECT-4.4"],"ask":{"call":"seatLimit","offering":{"seats":5,"noLimit":false},"locked":0},"reply":{"answer":{"free":5,"limit":5}}}',
    '{"id":"seat-rule-002","name":"Locks take seats first","protocol":["ELECT-4.4"],"ask":{"call":"seatLimit","offering":{"seats":3,"noLimit":false},"locked":2},"reply":{"answer":{"free":1,"limit":3}}}',
    '{"id":"seat-rule-003","name":"Locks alone may go over; never below 0","protocol":["ELECT-4.4"],"ask":{"call":"seatLimit","offering":{"seats":2,"noLimit":false},"locked":3},"reply":{"answer":{"free":0,"limit":2}}}',
    '{"id":"seat-rule-004","name":"No limit ticked","protocol":["ELECT-4.1"],"ask":{"call":"seatLimit","offering":{"seats":2,"noLimit":true},"locked":1},"reply":{"answer":{"free":null,"limit":null}}}',
    '{"id":"seat-rule-005","name":"Blank seats are no limit","protocol":["ELECT-4.1"],"ask":{"call":"seatLimit","offering":{"seats":null,"noLimit":false},"locked":0},"reply":{"answer":{"free":null,"limit":null}}}',
    '{"id":"seat-rule-006","name":"0 seats are no limit","protocol":["ELECT-4.1"],"ask":{"call":"seatLimit","offering":{"seats":0,"noLimit":false},"locked":1},"reply":{"answer":{"free":null,"limit":null}}}',
    '{"id":"seat-rule-007","name":"No limit left blank is not ticked","protocol":["ELECT-4.1"],"ask":{"call":"seatLimit","offering":{"seats":4,"noLimit":null},"locked":1},"reply":{"answer":{"free":3,"limit":4}}}',
    '{"id":"seat-rule-008","name":"Negative seats are a limit, with no seat free","protocol":["ELECT-4.4"],"ask":{"call":"seatLimit","offering":{"seats":-2,"noLimit":false},"locked":0},"reply":{"answer":{"free":0,"limit":-2}}}',
    '{"id":"seat-rule-009","name":"Two divisions in one block are two times","protocol":["ELECT-4.10"],"ask":{"call":"electiveTimes","electiveSet":"s1","groups":[{"id":"g1","division":"d1","noDivision":false,"divisionOrder":1},{"id":"g2","division":"d2","noDivision":false,"divisionOrder":2}],"days":[{"day":"2027-07-06","grid":{"blocks":[{"id":"b1","name":"Period 1","startTime":"09:00"},{"id":"b2","name":"Period 2","startTime":"10:00"}],"groups":["g1","g2"],"items":[{"kind":"E","id":"s1"},{"kind":"A","id":"a9"}],"rows":[["1",""],["1",""]]}}],"offerings":[{"id":"o1","activity":"a1","proposed":false}],"eligibility":[]},"reply":{"answer":{"cells":["2027-07-06|b1|d1|g1","2027-07-06|b1|d2|g2"],"times":[{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-06","divisionId":"d1","divisionOrder":1,"groupIds":["g1"],"key":"2027-07-06|b1|d1","offeringIds":["o1"],"startTime":"09:00"},{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-06","divisionId":"d2","divisionOrder":2,"groupIds":["g2"],"key":"2027-07-06|b1|d2","offeringIds":["o1"],"startTime":"09:00"}]}}}',
    '{"id":"seat-rule-010","name":"Bunks of one division share its time","protocol":["ELECT-4.10"],"ask":{"call":"electiveTimes","electiveSet":"s1","groups":[{"id":"g1","division":"d1","noDivision":false,"divisionOrder":1},{"id":"g2","division":"d1","noDivision":false,"divisionOrder":1}],"days":[{"day":"2027-07-06","grid":{"blocks":[{"id":"b1","name":"Period 1","startTime":"09:00"},{"id":"b2","name":"Period 2","startTime":"10:00"}],"groups":["g1","g2"],"items":[{"kind":"E","id":"s1"},{"kind":"A","id":"a9"}],"rows":[["","1"],["","1"]]}}],"offerings":[{"id":"o1","activity":"a1","proposed":false}],"eligibility":[]},"reply":{"answer":{"cells":["2027-07-06|b2|d1|g1","2027-07-06|b2|d1|g2"],"times":[{"blockId":"b2","blockName":"Period 2","blockOrder":1,"day":"2027-07-06","divisionId":"d1","divisionOrder":1,"groupIds":["g1","g2"],"key":"2027-07-06|b2|d1","offeringIds":["o1"],"startTime":"10:00"}]}}}',
    '{"id":"seat-rule-011","name":"Bunks in No division share one time with no division","protocol":["ELECT-4.10"],"ask":{"call":"electiveTimes","electiveSet":"s1","groups":[{"id":"g1","division":"d9","noDivision":true,"divisionOrder":5},{"id":"g2","division":"d8","noDivision":true,"divisionOrder":1},{"id":"g3","division":"d1","noDivision":false,"divisionOrder":0}],"days":[{"day":"2027-07-06","grid":{"blocks":[{"id":"b1","name":"Period 1","startTime":"09:00"}],"groups":["g1","g2","g3"],"items":[{"kind":"E","id":"s1"},{"kind":"A","id":"a9"}],"rows":[["1"],["1"],["1"]]}}],"offerings":[{"id":"o1","activity":"a1","proposed":false}],"eligibility":[]},"reply":{"answer":{"cells":["2027-07-06|b1|d1|g3","2027-07-06|b1|null|g1","2027-07-06|b1|null|g2"],"times":[{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-06","divisionId":"d1","divisionOrder":0,"groupIds":["g3"],"key":"2027-07-06|b1|d1","offeringIds":["o1"],"startTime":"09:00"},{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-06","divisionId":null,"divisionOrder":0,"groupIds":["g1","g2"],"key":"2027-07-06|b1|null","offeringIds":["o1"],"startTime":"09:00"}]}}}',
    '{"id":"seat-rule-012","name":"A bunk with no division is at a time with no division, order 0","protocol":["ELECT-4.10"],"ask":{"call":"electiveTimes","electiveSet":"s1","groups":[{"id":"g1","division":null,"noDivision":false,"divisionOrder":7},{"id":"g2","division":"d1","noDivision":false,"divisionOrder":-1}],"days":[{"day":"2027-07-06","grid":{"blocks":[{"id":"b1","name":"Period 1","startTime":"09:00"}],"groups":["g1","g2"],"items":[{"kind":"E","id":"s1"},{"kind":"A","id":"a9"}],"rows":[["1"],["1"]]}}],"offerings":[{"id":"o1","activity":"a1","proposed":false}],"eligibility":[]},"reply":{"answer":{"cells":["2027-07-06|b1|d1|g2","2027-07-06|b1|null|g1"],"times":[{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-06","divisionId":"d1","divisionOrder":-1,"groupIds":["g2"],"key":"2027-07-06|b1|d1","offeringIds":["o1"],"startTime":"09:00"},{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-06","divisionId":null,"divisionOrder":0,"groupIds":["g1"],"key":"2027-07-06|b1|null","offeringIds":["o1"],"startTime":"09:00"}]}}}',
    '{"id":"seat-rule-013","name":"Carry-on cells hold the set too","protocol":["ELECT-5.14"],"ask":{"call":"electiveTimes","electiveSet":"s1","groups":[{"id":"g1","division":"d1","noDivision":false,"divisionOrder":1},{"id":"g2","division":"d2","noDivision":false,"divisionOrder":2}],"days":[{"day":"2027-07-06","grid":{"blocks":[{"id":"b1","name":"Period 1","startTime":"09:00"},{"id":"b2","name":"Period 2","startTime":"10:00"},{"id":"b3","name":"Period 3","startTime":"11:00"}],"groups":["g1","g2"],"items":[{"kind":"E","id":"s1"},{"kind":"A","id":"a9"}],"rows":[["1","^","^"],["2","^","1"]]}}],"offerings":[{"id":"o1","activity":"a1","proposed":false}],"eligibility":[]},"reply":{"answer":{"cells":["2027-07-06|b1|d1|g1","2027-07-06|b2|d1|g1","2027-07-06|b3|d1|g1","2027-07-06|b3|d2|g2"],"times":[{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-06","divisionId":"d1","divisionOrder":1,"groupIds":["g1"],"key":"2027-07-06|b1|d1","offeringIds":["o1"],"startTime":"09:00"},{"blockId":"b2","blockName":"Period 2","blockOrder":1,"day":"2027-07-06","divisionId":"d1","divisionOrder":1,"groupIds":["g1"],"key":"2027-07-06|b2|d1","offeringIds":["o1"],"startTime":"10:00"},{"blockId":"b3","blockName":"Period 3","blockOrder":2,"day":"2027-07-06","divisionId":"d1","divisionOrder":1,"groupIds":["g1"],"key":"2027-07-06|b3|d1","offeringIds":["o1"],"startTime":"11:00"},{"blockId":"b3","blockName":"Period 3","blockOrder":2,"day":"2027-07-06","divisionId":"d2","divisionOrder":2,"groupIds":["g2"],"key":"2027-07-06|b3|d2","offeringIds":["o1"],"startTime":"11:00"}]}}}',
    '{"id":"seat-rule-014","name":"Days, blocks and divisions in the order of the week","protocol":["ELECT-4.10"],"ask":{"call":"electiveTimes","electiveSet":"s1","groups":[{"id":"g1","division":"d1","noDivision":false,"divisionOrder":1},{"id":"g2","division":"d2","noDivision":false,"divisionOrder":2}],"days":[{"day":"2027-07-07","grid":{"blocks":[{"id":"b1","name":"Period 1","startTime":"09:00"},{"id":"b2","name":"Period 2","startTime":"10:00"}],"groups":["g2","g1"],"items":[{"kind":"E","id":"s1"},{"kind":"A","id":"a9"}],"rows":[["1","1"],["1",""]]}},{"day":"2027-07-06","grid":{"blocks":[{"id":"b1","name":"Period 1","startTime":"09:00"},{"id":"b2","name":"Period 2","startTime":"10:00"}],"groups":["g1"],"items":[{"kind":"E","id":"s1"},{"kind":"A","id":"a9"}],"rows":[["","1"]]}}],"offerings":[{"id":"o1","activity":"a1","proposed":false}],"eligibility":[]},"reply":{"answer":{"cells":["2027-07-06|b2|d1|g1","2027-07-07|b1|d1|g1","2027-07-07|b1|d2|g2","2027-07-07|b2|d2|g2"],"times":[{"blockId":"b2","blockName":"Period 2","blockOrder":1,"day":"2027-07-06","divisionId":"d1","divisionOrder":1,"groupIds":["g1"],"key":"2027-07-06|b2|d1","offeringIds":["o1"],"startTime":"10:00"},{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-07","divisionId":"d1","divisionOrder":1,"groupIds":["g1"],"key":"2027-07-07|b1|d1","offeringIds":["o1"],"startTime":"09:00"},{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-07","divisionId":"d2","divisionOrder":2,"groupIds":["g2"],"key":"2027-07-07|b1|d2","offeringIds":["o1"],"startTime":"09:00"},{"blockId":"b2","blockName":"Period 2","blockOrder":1,"day":"2027-07-07","divisionId":"d2","divisionOrder":2,"groupIds":["g2"],"key":"2027-07-07|b2|d2","offeringIds":["o1"],"startTime":"10:00"}]}}}',
    '{"id":"seat-rule-015","name":"Equal division order falls to the division id","protocol":["ELECT-4.10"],"ask":{"call":"electiveTimes","electiveSet":"s1","groups":[{"id":"g1","division":"d2","noDivision":false,"divisionOrder":1},{"id":"g2","division":"d1","noDivision":false,"divisionOrder":1}],"days":[{"day":"2027-07-06","grid":{"blocks":[{"id":"b1","name":"Period 1","startTime":"09:00"}],"groups":["g1","g2"],"items":[{"kind":"E","id":"s1"},{"kind":"A","id":"a9"}],"rows":[["1"],["1"]]}}],"offerings":[{"id":"o1","activity":"a1","proposed":false}],"eligibility":[]},"reply":{"answer":{"cells":["2027-07-06|b1|d1|g2","2027-07-06|b1|d2|g1"],"times":[{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-06","divisionId":"d1","divisionOrder":1,"groupIds":["g2"],"key":"2027-07-06|b1|d1","offeringIds":["o1"],"startTime":"09:00"},{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-06","divisionId":"d2","divisionOrder":1,"groupIds":["g1"],"key":"2027-07-06|b1|d2","offeringIds":["o1"],"startTime":"09:00"}]}}}',
    '{"id":"seat-rule-016","name":"Blank division order is 0","protocol":["ELECT-4.10"],"ask":{"call":"electiveTimes","electiveSet":"s1","groups":[{"id":"g1","division":"d1","noDivision":false,"divisionOrder":null},{"id":"g2","division":"d2","noDivision":false,"divisionOrder":-3}],"days":[{"day":"2027-07-06","grid":{"blocks":[{"id":"b1","name":"Period 1","startTime":"09:00"}],"groups":["g1","g2"],"items":[{"kind":"E","id":"s1"},{"kind":"A","id":"a9"}],"rows":[["1"],["1"]]}}],"offerings":[{"id":"o1","activity":"a1","proposed":false}],"eligibility":[]},"reply":{"answer":{"cells":["2027-07-06|b1|d1|g1","2027-07-06|b1|d2|g2"],"times":[{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-06","divisionId":"d2","divisionOrder":-3,"groupIds":["g2"],"key":"2027-07-06|b1|d2","offeringIds":["o1"],"startTime":"09:00"},{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-06","divisionId":"d1","divisionOrder":0,"groupIds":["g1"],"key":"2027-07-06|b1|d1","offeringIds":["o1"],"startTime":"09:00"}]}}}',
    '{"id":"seat-rule-017","name":"Another set, another kind, and a bunk not the program\'s are left out","protocol":["ELECT-5.14"],"ask":{"call":"electiveTimes","electiveSet":"s1","groups":[{"id":"g1","division":"d1","noDivision":false,"divisionOrder":1},{"id":"g2","division":"d2","noDivision":false,"divisionOrder":2}],"days":[{"day":"2027-07-06","grid":{"blocks":[{"id":"b1","name":"Period 1","startTime":"09:00"},{"id":"b2","name":"Period 2","startTime":"10:00"}],"groups":["g1","g2","g9"],"items":[{"kind":"E","id":"s1"},{"kind":"E","id":"s2"},{"kind":"A","id":"s1"}],"rows":[["1","2"],["3","1"],["1","1"]]}}],"offerings":[{"id":"o1","activity":"a1","proposed":false}],"eligibility":[]},"reply":{"answer":{"cells":["2027-07-06|b1|d1|g1","2027-07-06|b2|d2|g2"],"times":[{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-06","divisionId":"d1","divisionOrder":1,"groupIds":["g1"],"key":"2027-07-06|b1|d1","offeringIds":["o1"],"startTime":"09:00"},{"blockId":"b2","blockName":"Period 2","blockOrder":1,"day":"2027-07-06","divisionId":"d2","divisionOrder":2,"groupIds":["g2"],"key":"2027-07-06|b2|d2","offeringIds":["o1"],"startTime":"10:00"}]}}}',
    '{"id":"seat-rule-018","name":"Kind matched capitals aside","protocol":["ELECT-5.14"],"ask":{"call":"electiveTimes","electiveSet":"s1","groups":[{"id":"g1","division":"d1","noDivision":false,"divisionOrder":1},{"id":"g2","division":"d2","noDivision":false,"divisionOrder":2}],"days":[{"day":"2027-07-06","grid":{"blocks":[{"id":"b1","name":"Period 1","startTime":"09:00"}],"groups":["g1"],"items":[{"kind":"e","id":"s1"}],"rows":[["1"]]}}],"offerings":[{"id":"o1","activity":"a1","proposed":false}],"eligibility":[]},"reply":{"answer":{"cells":["2027-07-06|b1|d1|g1"],"times":[{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-06","divisionId":"d1","divisionOrder":1,"groupIds":["g1"],"key":"2027-07-06|b1|d1","offeringIds":["o1"],"startTime":"09:00"}]}}}',
    '{"id":"seat-rule-019","name":"Cells that name no item hold nothing","protocol":["ELECT-5.14"],"ask":{"call":"electiveTimes","electiveSet":"s1","groups":[{"id":"g1","division":"d1","noDivision":false,"divisionOrder":1},{"id":"g2","division":"d2","noDivision":false,"divisionOrder":2}],"days":[{"day":"2027-07-06","grid":{"blocks":[{"id":"b1","name":"Period 1","startTime":"09:00"},{"id":"b2","name":"Period 2","startTime":"10:00"},{"id":"b3","name":"Period 3","startTime":"11:00"}],"groups":["g1","g2"],"items":[{"kind":"E","id":"s1"},{"kind":"A","id":"a9"}],"rows":[["0","5","x"],["^",""]]}}],"offerings":[{"id":"o1","activity":"a1","proposed":false}],"eligibility":[]},"reply":{"answer":{"cells":[],"times":[]}}}',
    '{"id":"seat-rule-020","name":"A short row reads blank; a day not read is left out","protocol":["ELECT-5.14"],"ask":{"call":"electiveTimes","electiveSet":"s1","groups":[{"id":"g1","division":"d1","noDivision":false,"divisionOrder":1},{"id":"g2","division":"d2","noDivision":false,"divisionOrder":2}],"days":[{"day":"2027-07-06","grid":{"blocks":[{"id":"b1","name":"Period 1","startTime":"09:00"},{"id":"b2","name":"Period 2","startTime":"10:00"}],"groups":["g1"],"items":[{"kind":"E","id":"s1"},{"kind":"A","id":"a9"}],"rows":[["1"]]}},{"day":"2027-07-07","grid":null}],"offerings":[{"id":"o1","activity":"a1","proposed":false}],"eligibility":[]},"reply":{"answer":{"cells":["2027-07-06|b1|d1|g1"],"times":[{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-06","divisionId":"d1","divisionOrder":1,"groupIds":["g1"],"key":"2027-07-06|b1|d1","offeringIds":["o1"],"startTime":"09:00"}]}}}',
    '{"id":"seat-rule-021","name":"A bunk listed twice is counted twice","protocol":["ELECT-5.14"],"ask":{"call":"electiveTimes","electiveSet":"s1","groups":[{"id":"g1","division":"d1","noDivision":false,"divisionOrder":1},{"id":"g2","division":"d2","noDivision":false,"divisionOrder":2}],"days":[{"day":"2027-07-06","grid":{"blocks":[{"id":"b1","name":"Period 1","startTime":"09:00"}],"groups":["g1","g1"],"items":[{"kind":"E","id":"s1"},{"kind":"A","id":"a9"}],"rows":[["1"],["1"]]}}],"offerings":[{"id":"o1","activity":"a1","proposed":false}],"eligibility":[]},"reply":{"answer":{"cells":["2027-07-06|b1|d1|g1","2027-07-06|b1|d1|g1"],"times":[{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-06","divisionId":"d1","divisionOrder":1,"groupIds":["g1","g1"],"key":"2027-07-06|b1|d1","offeringIds":["o1"],"startTime":"09:00"}]}}}',
    '{"id":"seat-rule-022","name":"The last row of a bunk is the one read","protocol":["ELECT-4.10"],"ask":{"call":"electiveTimes","electiveSet":"s1","groups":[{"id":"g1","division":"d1","noDivision":false,"divisionOrder":1},{"id":"g1","division":"d2","noDivision":false,"divisionOrder":2}],"days":[{"day":"2027-07-06","grid":{"blocks":[{"id":"b1","name":"Period 1","startTime":"09:00"}],"groups":["g1"],"items":[{"kind":"E","id":"s1"},{"kind":"A","id":"a9"}],"rows":[["1"]]}}],"offerings":[{"id":"o1","activity":"a1","proposed":false}],"eligibility":[]},"reply":{"answer":{"cells":["2027-07-06|b1|d2|g1"],"times":[{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-06","divisionId":"d2","divisionOrder":2,"groupIds":["g1"],"key":"2027-07-06|b1|d2","offeringIds":["o1"],"startTime":"09:00"}]}}}',
    '{"id":"seat-rule-023","name":"Only confirmed offerings, in the order given","protocol":["ELECT-4.11"],"ask":{"call":"electiveTimes","electiveSet":"s1","groups":[{"id":"g1","division":"d1","noDivision":false,"divisionOrder":1},{"id":"g2","division":"d2","noDivision":false,"divisionOrder":2}],"days":[{"day":"2027-07-06","grid":{"blocks":[{"id":"b1","name":"Period 1","startTime":"09:00"}],"groups":["g1"],"items":[{"kind":"E","id":"s1"},{"kind":"A","id":"a9"}],"rows":[["1"]]}}],"offerings":[{"id":"o2","activity":"a2","proposed":false},{"id":"o1","activity":"a1","proposed":true},{"id":"o3","activity":"a3","proposed":null}],"eligibility":[]},"reply":{"answer":{"cells":["2027-07-06|b1|d1|g1"],"times":[{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-06","divisionId":"d1","divisionOrder":1,"groupIds":["g1"],"key":"2027-07-06|b1|d1","offeringIds":["o2","o3"],"startTime":"09:00"}]}}}',
    '{"id":"seat-rule-024","name":"Eligibility by division or bunk; none means everyone","protocol":["ELECT-4.11"],"ask":{"call":"electiveTimes","electiveSet":"s1","groups":[{"id":"g1","division":"d1","noDivision":false,"divisionOrder":1},{"id":"g2","division":"d2","noDivision":false,"divisionOrder":2}],"days":[{"day":"2027-07-06","grid":{"blocks":[{"id":"b1","name":"Period 1","startTime":"09:00"}],"groups":["g1","g2"],"items":[{"kind":"E","id":"s1"},{"kind":"A","id":"a9"}],"rows":[["1"],["1"]]}}],"offerings":[{"id":"o1","activity":"a1"},{"id":"o2","activity":"a2"},{"id":"o3","activity":"a3"},{"id":"o4","activity":"a4"}],"eligibility":[{"activity":"a1","division":"d1"},{"activity":"a2","group":"g2"},{"activity":"a3","division":"d7","group":"g7"}]},"reply":{"answer":{"cells":["2027-07-06|b1|d1|g1","2027-07-06|b1|d2|g2"],"times":[{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-06","divisionId":"d1","divisionOrder":1,"groupIds":["g1"],"key":"2027-07-06|b1|d1","offeringIds":["o1","o4"],"startTime":"09:00"},{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-06","divisionId":"d2","divisionOrder":2,"groupIds":["g2"],"key":"2027-07-06|b1|d2","offeringIds":["o2","o4"],"startTime":"09:00"}]}}}',
    '{"id":"seat-rule-025","name":"No division\'s shared time is open only by its bunks","protocol":["ELECT-4.10"],"ask":{"call":"electiveTimes","electiveSet":"s1","groups":[{"id":"g1","division":"d1","noDivision":true,"divisionOrder":1}],"days":[{"day":"2027-07-06","grid":{"blocks":[{"id":"b1","name":"Period 1","startTime":"09:00"}],"groups":["g1"],"items":[{"kind":"E","id":"s1"},{"kind":"A","id":"a9"}],"rows":[["1"]]}}],"offerings":[{"id":"o1","activity":"a1"},{"id":"o2","activity":"a2"}],"eligibility":[{"activity":"a1","division":"d1"},{"activity":"a2","group":"g1"}]},"reply":{"answer":{"cells":["2027-07-06|b1|null|g1"],"times":[{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-06","divisionId":null,"divisionOrder":0,"groupIds":["g1"],"key":"2027-07-06|b1|null","offeringIds":["o2"],"startTime":"09:00"}]}}}',
    '{"id":"seat-rule-026","name":"An offering with no activity takes the rows with none","protocol":["ELECT-4.11"],"ask":{"call":"electiveTimes","electiveSet":"s1","groups":[{"id":"g1","division":"d1","noDivision":false,"divisionOrder":1},{"id":"g2","division":"d2","noDivision":false,"divisionOrder":2}],"days":[{"day":"2027-07-06","grid":{"blocks":[{"id":"b1","name":"Period 1","startTime":"09:00"}],"groups":["g1"],"items":[{"kind":"E","id":"s1"},{"kind":"A","id":"a9"}],"rows":[["1"]]}}],"offerings":[{"id":"o1","activity":null},{"id":"o2","activity":"a2"}],"eligibility":[{"activity":null,"division":"d5"}]},"reply":{"answer":{"cells":["2027-07-06|b1|d1|g1"],"times":[{"blockId":"b1","blockName":"Period 1","blockOrder":0,"day":"2027-07-06","divisionId":"d1","divisionOrder":1,"groupIds":["g1"],"key":"2027-07-06|b1|d1","offeringIds":["o2"],"startTime":"09:00"}]}}}',
    '{"id":"seat-rule-027","name":"Each camper counted at their bunk\'s time","protocol":["ELECT-4.11"],"ask":{"call":"seatCounts","times":[{"key":"2027-07-06|b1|d1","day":"2027-07-06","blockId":"b1","groupIds":["g1"],"offeringIds":["o1","o2"]},{"key":"2027-07-06|b1|d2","day":"2027-07-06","blockId":"b1","groupIds":["g2","g3"],"offeringIds":["o1"]},{"key":"2027-07-07|b1|d1","day":"2027-07-07","blockId":"b1","groupIds":["g1"],"offeringIds":["o1"]}],"seated":[{"group":"g1","day":"2027-07-06","blockId":"b1","offering":"o1"},{"group":"g2","day":"2027-07-06","blockId":"b1","offering":"o1"},{"group":"g3","day":"2027-07-06","blockId":"b1","offering":"o1"},{"group":"g1","day":"2027-07-06","blockId":"b1","offering":"o2"}],"added":[],"at":[{"time":"2027-07-06|b1|d2","offering":"o1"},{"time":"2027-07-07|b1|d1","offering":"o1"}]},"reply":{"answer":{"at":[2,0],"counted":[{"count":1,"offering":"o1","time":"2027-07-06|b1|d1"},{"count":2,"offering":"o1","time":"2027-07-06|b1|d2"},{"count":1,"offering":"o2","time":"2027-07-06|b1|d1"}]}}}',
    '{"id":"seat-rule-028","name":"A camper with no bunk sits at the first time there","protocol":["ELECT-4.11"],"ask":{"call":"seatCounts","times":[{"key":"2027-07-06|b1|d1","day":"2027-07-06","blockId":"b1","groupIds":["g1"],"offeringIds":["o1","o2"]},{"key":"2027-07-06|b1|d2","day":"2027-07-06","blockId":"b1","groupIds":["g2","g3"],"offeringIds":["o1"]},{"key":"2027-07-07|b1|d1","day":"2027-07-07","blockId":"b1","groupIds":["g1"],"offeringIds":["o1"]}],"seated":[{"group":null,"day":"2027-07-06","blockId":"b1","offering":"o1"},{"group":null,"day":"2027-07-06","blockId":"b1","offering":"o1"}],"added":[],"at":[]},"reply":{"answer":{"at":[],"counted":[{"count":2,"offering":"o1","time":"2027-07-06|b1|d1"}]}}}',
    '{"id":"seat-rule-029","name":"A seat no time takes, or not offered then, is not counted","protocol":["ELECT-4.11"],"ask":{"call":"seatCounts","times":[{"key":"2027-07-06|b1|d1","day":"2027-07-06","blockId":"b1","groupIds":["g1"],"offeringIds":["o1","o2"]},{"key":"2027-07-06|b1|d2","day":"2027-07-06","blockId":"b1","groupIds":["g2","g3"],"offeringIds":["o1"]},{"key":"2027-07-07|b1|d1","day":"2027-07-07","blockId":"b1","groupIds":["g1"],"offeringIds":["o1"]}],"seated":[{"group":"g9","day":"2027-07-06","blockId":"b1","offering":"o1"},{"group":"g2","day":"2027-07-06","blockId":"b1","offering":"o2"},{"group":"g1","day":"2027-07-08","blockId":"b1","offering":"o1"},{"group":"g1","day":"2027-07-06","blockId":"b2","offering":"o1"}],"added":[],"at":[{"time":"2027-07-06|b1|d2","offering":"o2"}]},"reply":{"answer":{"at":[0],"counted":[]}}}',
    '{"id":"seat-rule-030","name":"Counted in the order first counted","protocol":["ELECT-4.11"],"ask":{"call":"seatCounts","times":[{"key":"2027-07-06|b1|d1","day":"2027-07-06","blockId":"b1","groupIds":["g1"],"offeringIds":["o1","o2"]},{"key":"2027-07-06|b1|d2","day":"2027-07-06","blockId":"b1","groupIds":["g2","g3"],"offeringIds":["o1"]},{"key":"2027-07-07|b1|d1","day":"2027-07-07","blockId":"b1","groupIds":["g1"],"offeringIds":["o1"]}],"seated":[{"group":"g1","day":"2027-07-07","blockId":"b1","offering":"o1"},{"group":"g1","day":"2027-07-06","blockId":"b1","offering":"o2"},{"group":"g1","day":"2027-07-07","blockId":"b1","offering":"o1"}],"added":[],"at":[]},"reply":{"answer":{"at":[],"counted":[{"count":2,"offering":"o1","time":"2027-07-07|b1|d1"},{"count":1,"offering":"o2","time":"2027-07-06|b1|d1"}]}}}',
    '{"id":"seat-rule-031","name":"Seats added at a time found, offered there or not","protocol":["ELECT-4.11"],"ask":{"call":"seatCounts","times":[{"key":"2027-07-06|b1|d1","day":"2027-07-06","blockId":"b1","groupIds":["g1"],"offeringIds":["o1","o2"]},{"key":"2027-07-06|b1|d2","day":"2027-07-06","blockId":"b1","groupIds":["g2","g3"],"offeringIds":["o1"]},{"key":"2027-07-07|b1|d1","day":"2027-07-07","blockId":"b1","groupIds":["g1"],"offeringIds":["o1"]}],"seated":[{"group":"g1","day":"2027-07-06","blockId":"b1","offering":"o1"}],"added":[{"time":"2027-07-06|b1|d1","offering":"o1"},{"time":"2027-07-06|b1|d2","offering":"o2"},{"time":"2027-07-06|b1|d2","offering":"o1"}],"at":[{"time":"2027-07-06|b1|d1","offering":"o1"}]},"reply":{"answer":{"at":[2],"counted":[{"count":2,"offering":"o1","time":"2027-07-06|b1|d1"},{"count":1,"offering":"o1","time":"2027-07-06|b1|d2"}]}}}',
    '{"id":"seat-rule-032","name":"A block blank on a seat and its time is one place","protocol":["ELECT-4.11"],"ask":{"call":"seatCounts","times":[{"key":"2027-07-06|null|d1","day":"2027-07-06","blockId":null,"groupIds":["g1"],"offeringIds":["o1"]}],"seated":[{"group":"g1","day":"2027-07-06","blockId":null,"offering":"o1"}],"added":[],"at":[]},"reply":{"answer":{"at":[],"counted":[{"count":1,"offering":"o1","time":"2027-07-06|null|d1"}]}}}'
  };
  // End of the cases.

  /** Made-up Ids of one object for a case's ids, in the order of those ids, and back. */
  private class Ids {
    private final String prefix;
    private final Set<String> named = new Set<String>();
    private final Map<String, Id> byCase = new Map<String, Id>();
    private final Map<Id, String> back = new Map<Id, String>();

    Ids(SObjectType type) {
      prefix = type.getDescribe().getKeyPrefix();
      // A time with no division is keyed and sorted as "null": a made-up division Id must sort
      // before it, as the cases' division ids ("d1") do.
      Assert.isTrue(prefix.compareTo('null') < 0, 'key prefix ' + prefix);
    }

    void name(Object caseId) {
      if (caseId != null) {
        named.add((String) caseId);
      }
    }

    void nameAll(Object caseIds) {
      for (Object each : (List<Object>) caseIds) {
        name(each);
      }
    }

    /** Gives each id named its Id, by the ids' order. */
    void fix() {
      List<String> sorted = new List<String>(named);
      sorted.sort();
      for (Integer i = 0; i < sorted.size(); i++) {
        Id made = Id.valueOf(prefix + String.valueOf(i + 1).leftPad(12, '0'));
        byCase.put(sorted[i], made);
        back.put(made, sorted[i]);
      }
    }

    Id of(Object caseId) {
      return caseId == null ? null : byCase.get((String) caseId);
    }

    String caseOf(Id made) {
      return made == null ? null : back.get(made);
    }

    List<Object> casesOf(List<Id> made) {
      List<Object> result = new List<Object>();
      for (Id each : made) {
        result.add(caseOf(each));
      }
      return result;
    }

    /** A key's or cell's part at `at` ("|"-separated), written back in the case's ids. */
    String inKey(String key, Integer at) {
      List<String> parts = key.split('\\|');
      if (parts[at] != 'null') {
        parts[at] = caseOf(Id.valueOf(parts[at]));
      }
      return String.join(parts, '|');
    }
  }

  private static List<Map<String, Object>> casesOf(String call) {
    List<Map<String, Object>> cases = RulebookCases.read(
      RulebookCases.ofCalls(CASES, new Set<String>{ call })
    );
    Assert.isFalse(cases.isEmpty(), 'no ' + call + ' case');
    return cases;
  }

  private static List<Map<String, Object>> rows(Object raw) {
    List<Map<String, Object>> result = new List<Map<String, Object>>();
    for (Object each : (List<Object>) raw) {
      result.add((Map<String, Object>) each);
    }
    return result;
  }

  // ELECT-4.1, ELECT-4.4
  @IsTest
  static void seatLimitsPassTheRulebooksCases() {
    for (Map<String, Object> testCase : casesOf('seatLimit')) {
      Map<String, Object> ask = (Map<String, Object>) testCase.get('ask');
      Map<String, Object> given = (Map<String, Object>) ask.get('offering');
      Offering__c offering = new Offering__c(
        Seats__c = (Integer) given.get('seats'),
        NoSeatLimit__c = given.get('noLimit') == true
      );
      RulebookCases.assertReply(
        testCase,
        new Map<String, Object>{
          'answer' => new Map<String, Object>{
            'limit' => ElectiveSeatCounts.limitOf(offering),
            'free' => ElectiveSeatTally.freeSeats(
              offering,
              (Integer) ask.get('locked')
            )
          }
        }
      );
    }
  }

  // ELECT-4.10, ELECT-5.14
  @IsTest
  static void electiveTimesPassTheRulebooksCases() {
    for (Map<String, Object> testCase : casesOf('electiveTimes')) {
      Map<String, Object> ask = (Map<String, Object>) testCase.get('ask');
      Ids groupIds = new Ids(Group__c.SObjectType);
      Ids divisionIds = new Ids(Division__c.SObjectType);
      Ids setIds = new Ids(ElectiveSet__c.SObjectType);
      Ids offeringIds = new Ids(Offering__c.SObjectType);
      Ids activityIds = new Ids(Activity__c.SObjectType);
      setIds.name(ask.get('electiveSet'));
      for (Map<String, Object> g : rows(ask.get('groups'))) {
        groupIds.name(g.get('id'));
        divisionIds.name(g.get('division'));
      }
      for (Map<String, Object> d : rows(ask.get('days'))) {
        Map<String, Object> grid = (Map<String, Object>) d.get('grid');
        if (grid != null) {
          groupIds.nameAll(grid.get('groups'));
          for (Map<String, Object> item : rows(grid.get('items'))) {
            setIds.name(item.get('id'));
          }
        }
      }
      for (Map<String, Object> o : rows(ask.get('offerings'))) {
        offeringIds.name(o.get('id'));
        activityIds.name(o.get('activity'));
      }
      for (Map<String, Object> e : rows(ask.get('eligibility'))) {
        activityIds.name(e.get('activity'));
        divisionIds.name(e.get('division'));
        groupIds.name(e.get('group'));
      }
      for (
        Ids each : new List<Ids>{
          groupIds,
          divisionIds,
          setIds,
          offeringIds,
          activityIds
        }
      ) {
        each.fix();
      }

      // The program's bunks, the last of an id kept, as a map keeps it.
      Map<Id, Group__c> groups = new Map<Id, Group__c>();
      for (Map<String, Object> g : rows(ask.get('groups'))) {
        Id divisionId = divisionIds.of(g.get('division'));
        Group__c grp = new Group__c(
          Id = groupIds.of(g.get('id')),
          Division__c = divisionId
        );
        if (divisionId != null) {
          grp.Division__r = new Division__c(
            Id = divisionId,
            NoDivision__c = g.get('noDivision') == true,
            SortOrder__c = (Integer) g.get('divisionOrder')
          );
        }
        groups.put(grp.Id, grp);
      }
      List<ScheduleDays.DayGrid> days = new List<ScheduleDays.DayGrid>();
      for (Map<String, Object> d : rows(ask.get('days'))) {
        ScheduleDays.DayGrid day = new ScheduleDays.DayGrid();
        day.day = Date.valueOf((String) d.get('day'));
        Map<String, Object> given = (Map<String, Object>) d.get('grid');
        if (given != null) {
          day.grid = gridOf(given, groupIds, setIds);
        }
        days.add(day);
      }
      List<Offering__c> offerings = new List<Offering__c>();
      for (Map<String, Object> o : rows(ask.get('offerings'))) {
        offerings.add(
          new Offering__c(
            Id = offeringIds.of(o.get('id')),
            Activity__c = activityIds.of(o.get('activity')),
            Proposed__c = o.get('proposed') == true
          )
        );
      }
      List<ActivityEligibility__c> eligibility = new List<ActivityEligibility__c>();
      for (Map<String, Object> e : rows(ask.get('eligibility'))) {
        eligibility.add(
          new ActivityEligibility__c(
            Activity__c = activityIds.of(e.get('activity')),
            Division__c = divisionIds.of(e.get('division')),
            Group__c = groupIds.of(e.get('group'))
          )
        );
      }

      ElectiveTimes times = new ElectiveTimes(
        days,
        setIds.of(ask.get('electiveSet')),
        groups
      );
      times.offer(offerings, new ElectiveOpenness(eligibility));

      List<Object> answered = new List<Object>();
      for (ElectivePeriod each : times.periods) {
        answered.add(
          new Map<String, Object>{
            'key' => divisionIds.inKey(each.key, 2),
            'day' => String.valueOf(each.day),
            'blockId' => each.blockId,
            'blockName' => each.blockName,
            'startTime' => each.startTime,
            'blockOrder' => each.blockOrder,
            'divisionId' => divisionIds.caseOf(each.divisionId),
            'divisionOrder' => each.divisionOrder,
            'groupIds' => groupIds.casesOf(each.groupIds),
            'offeringIds' => offeringIds.casesOf(each.offeringIds)
          }
        );
      }
      List<Object> cells = new List<Object>();
      for (String cell : times.cells) {
        cells.add(groupIds.inKey(divisionIds.inKey(cell, 2), 3));
      }
      RulebookCases.assertReply(
        testCase,
        new Map<String, Object>{
          'answer' => new Map<String, Object>{
            'times' => answered,
            'cells' => cells
          }
        }
      );
    }
  }

  /** A day's grid from the case's, its bunks' and items' ids made up. */
  private static ScheduleGrid gridOf(
    Map<String, Object> given,
    Ids groupIds,
    Ids setIds
  ) {
    ScheduleGrid grid = new ScheduleGrid();
    for (Map<String, Object> b : rows(given.get('blocks'))) {
      grid.blocks.add(
        new ScheduleGrid.Block((String) b.get('id'), (String) b.get('name'))
          .at((String) b.get('startTime'), null)
      );
    }
    for (Object g : (List<Object>) given.get('groups')) {
      Id made = groupIds.of(g);
      grid.groups.add(
        new ScheduleGrid.GroupRef(
          made == null ? null : String.valueOf(made),
          ''
        )
      );
    }
    for (Map<String, Object> item : rows(given.get('items'))) {
      Id made = setIds.of(item.get('id'));
      grid.items.add(
        new ScheduleGrid.Item(
          (String) item.get('kind'),
          made == null ? null : String.valueOf(made),
          ''
        )
      );
    }
    for (Object row : (List<Object>) given.get('rows')) {
      grid.rows.add(RulebookCases.texts(row));
    }
    return grid;
  }

  // ELECT-4.11
  @IsTest
  static void seatCountsPassTheRulebooksCases() {
    for (Map<String, Object> testCase : casesOf('seatCounts')) {
      Map<String, Object> ask = (Map<String, Object>) testCase.get('ask');
      Ids groupIds = new Ids(Group__c.SObjectType);
      Ids offeringIds = new Ids(Offering__c.SObjectType);
      for (Map<String, Object> t : rows(ask.get('times'))) {
        groupIds.nameAll(t.get('groupIds'));
        offeringIds.nameAll(t.get('offeringIds'));
      }
      for (Map<String, Object> s : rows(ask.get('seated'))) {
        groupIds.name(s.get('group'));
        offeringIds.name(s.get('offering'));
      }
      for (String field : new List<String>{ 'added', 'at' }) {
        for (Map<String, Object> a : rows(ask.get(field))) {
          offeringIds.name(a.get('offering'));
        }
      }
      groupIds.fix();
      offeringIds.fix();

      List<ElectivePeriod> periods = new List<ElectivePeriod>();
      Map<String, ElectivePeriod> byKey = new Map<String, ElectivePeriod>();
      for (Map<String, Object> t : rows(ask.get('times'))) {
        ElectivePeriod period = new ElectivePeriod();
        period.key = (String) t.get('key');
        period.day = Date.valueOf((String) t.get('day'));
        period.blockId = (String) t.get('blockId');
        for (Object g : (List<Object>) t.get('groupIds')) {
          period.groupIds.add(groupIds.of(g));
        }
        for (Object o : (List<Object>) t.get('offeringIds')) {
          period.offeringIds.add(offeringIds.of(o));
        }
        periods.add(period);
        if (!byKey.containsKey(period.key)) {
          byKey.put(period.key, period);
        }
      }
      ElectiveSeatCounts counts = new ElectiveSeatCounts(periods);
      for (Map<String, Object> s : rows(ask.get('seated'))) {
        counts.seat(
          groupIds.of(s.get('group')),
          ElectiveTimes.slotOf(
            Date.valueOf((String) s.get('day')),
            (String) s.get('blockId')
          ),
          offeringIds.of(s.get('offering'))
        );
      }
      for (Map<String, Object> a : rows(ask.get('added'))) {
        counts.add(
          byKey.get((String) a.get('time')),
          offeringIds.of(a.get('offering'))
        );
      }
      List<Object> asked = new List<Object>();
      for (Map<String, Object> a : rows(ask.get('at'))) {
        asked.add(
          counts.at(
            byKey.get((String) a.get('time')),
            offeringIds.of(a.get('offering'))
          )
        );
      }
      List<Object> counted = new List<Object>();
      for (ElectiveSeatCounts.Counted each : counts.counted()) {
        counted.add(
          new Map<String, Object>{
            'time' => each.period.key,
            'offering' => offeringIds.caseOf(each.offeringId),
            'count' => each.count
          }
        );
      }
      RulebookCases.assertReply(
        testCase,
        new Map<String, Object>{
          'answer' => new Map<String, Object>{
            'counted' => counted,
            'at' => asked
          }
        }
      );
    }
  }
}
