/**
 * Elective seats through an agent or the command line (docs/protocol/api.md API-1.66 to API-1.68):
 * the seats read as the Elective seats screen reads its run, with the run as read (seen); Assign
 * seats and a seat moved by hand saved through the screen's own saves, refused with nothing changed
 * when the seats changed since the agent read them. On AgentElectivesTestData's synthetic camp.
 */
@IsTest
private class AgentElectiveSeatsTest {
  private static final String OPENS = 'This assigns seats in Chugim in Week 1, in the Draft: ';

  // API-1.66
  @IsTest
  static void theSeatsReadAreTheScreensRunWithItsSeen() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      Test.startTest();
      List<Object> read = AgentElectivesTestData.send(
        'elective_seats_now',
        'GET',
        AgentElectivesTestData.asked(new Map<String, Object>())
      );
      List<Object> noSet = AgentElectivesTestData.send(
        'elective_seats_now',
        'GET',
        AgentElectivesTestData.asked(
          new Map<String, Object>{ 'elective_set' => 'Nope' }
        )
      );
      Test.stopTest();
      String said = (String) read[1];
      Assert.areEqual(200, read[0], said);
      Assert.isTrue(
        said.contains(
          'seen: ' +
          AgentElectivesTestData.seen(AgentElectivesTestData.revision())
        ),
        said
      );
      Assert.isTrue(said.contains('Monday, Period 1'), said);
      Assert.isTrue(said.contains('Archery, Drama'), said);
      Assert.isTrue(
        said.contains('Synthetic Camper 1 #SYN-0001, Group A: no seats'),
        said
      );
      Assert.areEqual(400, noSet[0], String.valueOf(noSet[1]));
    }
  }

  // API-1.67
  @IsTest
  static void assignIsTheScreensAssignWithTheSeatsSeen() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      Decimal seen = AgentElectivesTestData.revision();
      Test.startTest();
      List<Object> read = AgentElectivesTestData.send(
        'assign_elective_seats',
        'GET',
        AgentElectivesTestData.asked(new Map<String, Object>())
      );
      List<Object> stale = AgentElectivesTestData.send(
        'assign_elective_seats',
        'POST',
        AgentElectivesTestData.asked(
          new Map<String, Object>{
            'seen' => AgentElectivesTestData.seen(seen - 1),
            'seats' => AgentElectivesTestData.everyoneInDrama()
          }
        )
      );
      Integer afterStale = AgentElectivesTestData.seats().size();
      List<Object> noSeen = AgentElectivesTestData.send(
        'assign_elective_seats',
        'POST',
        AgentElectivesTestData.asked(
          new Map<String, Object>{
            'seats' => AgentElectivesTestData.everyoneInDrama()
          }
        )
      );
      List<Object> done = AgentElectivesTestData.send(
        'assign_elective_seats',
        'POST',
        AgentElectivesTestData.asked(
          new Map<String, Object>{
            'seen' => AgentElectivesTestData.seen(seen),
            'seats' => AgentElectivesTestData.everyoneInDrama()
          }
        )
      );
      Test.stopTest();
      Assert.areEqual(200, read[0]);
      Map<String, Object> inputs = (Map<String, Object>) read[1];
      Assert.isTrue(inputs.containsKey('view') && inputs.containsKey('labels'));
      Assert.areEqual(409, stale[0], String.valueOf(stale[1]));
      Assert.areEqual(0, afterStale, 'nothing assigned when refused');
      Assert.areEqual(400, noSeen[0], String.valueOf(noSeen[1]));
      Assert.areEqual(200, done[0], String.valueOf(done[1]));
      List<Assignment__c> now = AgentElectivesTestData.seats();
      Assert.areEqual(2, now.size());
      for (Assignment__c seat : now) {
        Assert.areEqual(
          AgentElectivesTestData.ids.get('Drama'),
          seat.Offering__c
        );
      }
      Assert.isTrue(
        AgentElectivesTestData.revision() > seen,
        'the run moved on'
      );
    }
  }

  /** Both campers assigned Drama, the first one's seat then locked; answers that camper. */
  private static Id lockedCamper() {
    AgentElectivesTestData.camp();
    ElectiveSeatSaves.AssignRequest request = new ElectiveSeatSaves.AssignRequest();
    request.runId = AgentElectivesTestData.runId;
    request.revision = AgentElectivesTestData.revision();
    request.seats = (List<ElectiveSeatSaves.SeatIn>) JSON.deserialize(
      JSON.serialize(AgentElectivesTestData.everyoneInDrama()),
      List<ElectiveSeatSaves.SeatIn>.class
    );
    ElectiveSeatsController.assignSeats(JSON.serialize(request));
    Assignment__c first = AgentElectivesTestData.seats()[0];
    update new Assignment__c(Id = first.Id, Locked__c = true);
    return first.Camper__c;
  }

  /** An Assign of everyone in Drama, with the run as it is now. */
  private static Map<String, Object> everyoneInDramaAsSeen() {
    return AgentElectivesTestData.asked(
      new Map<String, Object>{
        'seen' => AgentElectivesTestData.seen(
          AgentElectivesTestData.revision()
        ),
        'seats' => AgentElectivesTestData.everyoneInDrama()
      }
    );
  }

  /** The ask-first answer Assign gave last. */
  private static String said() {
    return (String) ((Map<String, Object>) JSON.deserializeUntyped(
        RestContext.response.responseBody.toString()
      ))
      .get('message');
  }

  /** Assign's preview for these seats, asked on its own. */
  private static String said(Map<String, Object> body) {
    AgentAskFirstTestCalls.confirmFor(new AgentAssignElectiveSeats(), body);
    return said();
  }

  // API-1.106
  @IsTest
  static void assignAsksFirstAndIsDoneOnlyWithItsOwnConfirm() {
    System.runAs(TestData.scheduler()) {
      lockedCamper();
      Decimal seen = AgentElectivesTestData.revision();
      Map<String, Object> body = everyoneInDramaAsSeen();
      String confirm = AgentAskFirstTestCalls.confirmFor(
        new AgentAssignElectiveSeats(),
        body
      );
      String preview = said();
      Decimal afterPreview = AgentElectivesTestData.revision();
      Test.startTest();
      Map<String, Object> yes = body.clone();
      yes.put(AgentAskFirst.FIELD, confirm);
      List<Object> done = AgentElectivesTestData.send(
        'assign_elective_seats',
        'POST',
        yes
      );
      Test.stopTest();
      Assert.areEqual(
        AgentAskFirst.NOT_YET +
          ' ' +
          OPENS +
          'no seat changes; 1 seat stays as it is, and the 1 locked seat stays. There is no undo.',
        preview
      );
      Assert.areEqual(seen, afterPreview, 'nothing done on the preview');
      Assert.areEqual(200, done[0], String.valueOf(done[1]));
      Assert.isTrue(AgentElectivesTestData.revision() > seen, 'assigned');
    }
  }

  // API-1.106 (its own test, so each request has its own query limits)
  @IsTest
  static void anotherAssignsConfirmIsRefusedWithNothingDone() {
    System.runAs(TestData.scheduler()) {
      lockedCamper();
      Decimal seen = AgentElectivesTestData.revision();
      Map<String, Object> body = everyoneInDramaAsSeen();
      Map<String, Object> none = body.clone();
      none.put('seats', new List<Object>());
      String noneConfirm = AgentAskFirstTestCalls.confirmFor(
        new AgentAssignElectiveSeats(),
        none
      );
      Test.startTest();
      Map<String, Object> wrong = body.clone();
      wrong.put(AgentAskFirst.FIELD, noneConfirm);
      List<Object> refused = AgentElectivesTestData.send(
        'assign_elective_seats',
        'POST',
        wrong
      );
      Test.stopTest();
      Assert.areEqual(409, refused[0], String.valueOf(refused[1]));
      Assert.areEqual(
        seen,
        AgentElectivesTestData.revision(),
        'nothing done on another confirm'
      );
    }
  }

  // API-1.106
  @IsTest
  static void assignSaysOnlyTheSeatsThatChange() {
    System.runAs(TestData.scheduler()) {
      Id locked = lockedCamper();
      Map<String, Object> archery = everyoneInDramaAsSeen();
      for (Object each : (List<Object>) archery.get('seats')) {
        Map<String, Object> seat = (Map<String, Object>) each;
        if (seat.get('camperId') != locked) {
          seat.put('offeringId', AgentElectivesTestData.ids.get('Archery'));
        }
      }
      Map<String, Object> none = everyoneInDramaAsSeen();
      none.put('seats', new List<Object>());
      Decimal seen = AgentElectivesTestData.revision();
      Test.startTest();
      String archerySaid = said(archery);
      String noneSaid = said(none);
      Test.stopTest();
      Assert.isTrue(
        archerySaid.contains(
          OPENS +
          '1 seat moved to another elective; the 1 locked seat stays. There is no undo.'
        ),
        archerySaid
      );
      Assert.isTrue(
        noneSaid.contains(
          OPENS + '1 seat taken out; the 1 locked seat stays. There is no undo.'
        ),
        noneSaid
      );
      Assert.areEqual(seen, AgentElectivesTestData.revision(), 'nothing done');
    }
  }

  // API-1.106
  @IsTest
  static void aSeatOnlyLinkedDifferentlyStaysInItsElective() {
    System.runAs(TestData.scheduler()) {
      Id locked = lockedCamper();
      LinkedChoice__c link = new LinkedChoice__c(
        ElectiveSet__c = AgentElectivesTestData.ids.get('Chugim'),
        Name = 'Drama both days',
        Offering__c = AgentElectivesTestData.ids.get('Drama'),
        AppliesTo__c = 'All',
        SortOrder__c = 1
      );
      Database.insert(link, AccessLevel.USER_MODE);
      // Its one time, so a seat sent as part of it can be saved (API-1.181: a preview whose yes
      // would be refused isn't shown).
      Database.insert(
        new LinkedChoiceTime__c(
          LinkedChoice__c = link.Id,
          Weekday__c = 'Monday',
          TimeBlock__c = AgentElectivesTestData.ids.get('Period 1')
        ),
        AccessLevel.USER_MODE
      );
      Map<String, Object> linking = everyoneInDramaAsSeen();
      for (Object each : (List<Object>) linking.get('seats')) {
        Map<String, Object> seat = (Map<String, Object>) each;
        if (seat.get('camperId') != locked) {
          seat.put('linkedChoiceId', link.Id);
        }
      }
      String linkAdded = said(linking);
      // seats() are in camper order and lockedCamper() locked the first.
      update new Assignment__c(
        Id = AgentElectivesTestData.seats()[1].Id,
        LinkedChoice__c = link.Id
      );
      Test.startTest();
      String linkGone = said(everyoneInDramaAsSeen());
      Test.stopTest();
      String stays =
        OPENS +
        'no seat changes; 1 seat stays as it is, and the 1 locked seat stays. There is no undo.';
      Assert.isTrue(linkAdded.contains(stays), linkAdded);
      Assert.isTrue(linkGone.contains(stays), linkGone);
    }
  }

  // API-1.68
  @IsTest
  static void aMoveIsTheScreensMoveLockedWithTheSeatsSeen() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      ElectiveSeatSaves.AssignRequest request = new ElectiveSeatSaves.AssignRequest();
      request.runId = AgentElectivesTestData.runId;
      request.revision = AgentElectivesTestData.revision();
      request.seats = (List<ElectiveSeatSaves.SeatIn>) JSON.deserialize(
        JSON.serialize(AgentElectivesTestData.everyoneInDrama()),
        List<ElectiveSeatSaves.SeatIn>.class
      );
      ElectiveSeatsController.assignSeats(JSON.serialize(request));
      Decimal seen = AgentElectivesTestData.revision();
      Map<String, Object> move = new Map<String, Object>{
        'camper' => 'synthetic camper 1',
        'day' => 'Monday',
        'time' => 'Period 1',
        'elective' => 'Archery'
      };
      Test.startTest();
      Map<String, Object> stale = move.clone();
      stale.put('seen', AgentElectivesTestData.seen(seen - 1));
      List<Object> refused = AgentElectivesTestData.send(
        'move_elective_seat',
        'POST',
        AgentElectivesTestData.asked(stale)
      );
      Map<String, Object> unknown = move.clone();
      unknown.put('camper', 'Nobody');
      unknown.put('seen', AgentElectivesTestData.seen(seen));
      List<Object> nobody = AgentElectivesTestData.send(
        'move_elective_seat',
        'POST',
        AgentElectivesTestData.asked(unknown)
      );
      Map<String, Object> byNumber = move.clone();
      byNumber.put('camper', '#SYN-0001');
      byNumber.put('seen', AgentElectivesTestData.seen(seen));
      List<Object> done = AgentElectivesTestData.send(
        'move_elective_seat',
        'POST',
        AgentElectivesTestData.asked(byNumber)
      );
      Test.stopTest();
      Assert.areEqual(409, refused[0], String.valueOf(refused[1]));
      Assert.areEqual(400, nobody[0], String.valueOf(nobody[1]));
      Assert.areEqual(200, done[0], String.valueOf(done[1]));
      Assert.areEqual('Moved Synthetic Camper 1 to Archery, locked.', done[1]);
      Assignment__c first = AgentElectivesTestData.seats()[0];
      Assert.areEqual(
        AgentElectivesTestData.ids.get('Archery'),
        first.Offering__c
      );
      Assert.isTrue(first.Locked__c && first.ByHand__c, 'by hand, locked');
      Assert.areEqual(
        AgentElectivesTestData.ids.get('Drama'),
        AgentElectivesTestData.seats()[1].Offering__c
      );
    }
  }

  /** Both campers in Drama, Archery down to one seat: the camp the two move tests share. */
  private static void dramaAndOneArcherySeat() {
    AgentElectivesTestData.camp();
    ElectiveSeatSaves.AssignRequest request = new ElectiveSeatSaves.AssignRequest();
    request.runId = AgentElectivesTestData.runId;
    request.revision = AgentElectivesTestData.revision();
    request.seats = (List<ElectiveSeatSaves.SeatIn>) JSON.deserialize(
      JSON.serialize(AgentElectivesTestData.everyoneInDrama()),
      List<ElectiveSeatSaves.SeatIn>.class
    );
    ElectiveSeatsController.assignSeats(JSON.serialize(request));
    Database.update(
      new Offering__c(
        Id = AgentElectivesTestData.ids.get('Archery'),
        Seats__c = 1
      ),
      AccessLevel.USER_MODE
    );
  }

  // API-1.68: a move to the seat a camper holds says so truthfully, to the AI and on screen.
  @IsTest
  static void aMoveToTheSeatHeldSaysSo() {
    System.runAs(TestData.scheduler()) {
      dramaAndOneArcherySeat();
      Test.startTest();
      List<Object> already = move('Synthetic Camper 1', 'Drama');
      String screen;
      try {
        ElectiveSeatChange.ChangeRequest same = new ElectiveSeatChange.ChangeRequest();
        same.runId = AgentElectivesTestData.runId;
        same.revision = AgentElectivesTestData.revision();
        same.camperId = AgentElectivesTestData.campers[0];
        same.day = AgentElectivesTestData.MONDAY;
        same.blockId = AgentElectivesTestData.ids.get('Period 1');
        same.offeringId = AgentElectivesTestData.ids.get('Drama');
        ElectiveSeatsController.changeSeat(JSON.serialize(same));
      } catch (Exception e) {
        screen = ScreenErrors.words(e);
      }
      Test.stopTest();
      String words = 'Synthetic Camper 1 is already in Drama then; nothing changed.';
      Assert.areEqual(200, already[0], String.valueOf(already[1]));
      Assert.areEqual(words, already[1]);
      Assert.areEqual(words, screen);
    }
  }

  // ELECT-5.2, LOCK-4.13: a locked seat isn't moved, by an AI or on screen, until it is unlocked.
  @IsTest
  static void aLockedSeatIsNotMovedUntilUnlocked() {
    System.runAs(TestData.scheduler()) {
      dramaAndOneArcherySeat();
      Assignment__c first = AgentElectivesTestData.seats()[0];
      update new Assignment__c(Id = first.Id, Locked__c = true);
      Test.startTest();
      Decimal revision = AgentElectivesTestData.revision();
      List<Object> refused = move('Synthetic Camper 1', 'Archery');
      ElectiveSeatChange.ChangeRequest request = new ElectiveSeatChange.ChangeRequest();
      request.runId = AgentElectivesTestData.runId;
      request.revision = revision;
      request.camperId = AgentElectivesTestData.campers[0];
      request.day = AgentElectivesTestData.MONDAY;
      request.blockId = AgentElectivesTestData.ids.get('Period 1');
      request.offeringId = AgentElectivesTestData.ids.get('Archery');
      String screen;
      try {
        ElectiveSeatsController.changeSeat(JSON.serialize(request));
      } catch (Exception e) {
        screen = ScreenErrors.words(e);
      }
      Id held = AgentElectivesTestData.seats()[0].Offering__c;
      Decimal unchanged = AgentElectivesTestData.revision();
      update new Assignment__c(Id = first.Id, Locked__c = false);
      List<Object> done = move('Synthetic Camper 1', 'Archery');
      Test.stopTest();
      String words = 'Locked: Synthetic Camper 1 · Monday · Period 1';
      Assert.areEqual(words, screen);
      // Refused, as a locked schedule cell is; not a conflict: nobody changed it since.
      Assert.areEqual(400, refused[0], String.valueOf(refused[1]));
      Assert.isTrue(
        String.valueOf(refused[1]).contains(words),
        String.valueOf(refused[1])
      );
      Assert.areEqual(AgentElectivesTestData.ids.get('Drama'), held);
      Assert.areEqual(revision, unchanged, 'nothing changed');
      Assert.areEqual(200, done[0], String.valueOf(done[1]));
    }
  }

  // ELECT-4.5, API-1.68: a move into a full offering goes through, locked, and the offering is
  // said over its seats, on screen and to the AI (Greg, 2026-11-07).
  @IsTest
  static void aMoveIntoAFullOfferingGoesOverAndIsSaid() {
    System.runAs(TestData.scheduler()) {
      dramaAndOneArcherySeat();
      Test.startTest();
      // On screen, the first camper takes Archery's one seat.
      ElectiveSeatChange.ChangeRequest first = new ElectiveSeatChange.ChangeRequest();
      first.runId = AgentElectivesTestData.runId;
      first.revision = AgentElectivesTestData.revision();
      first.camperId = AgentElectivesTestData.campers[0];
      first.day = AgentElectivesTestData.MONDAY;
      first.blockId = AgentElectivesTestData.ids.get('Period 1');
      first.offeringId = AgentElectivesTestData.ids.get('Archery');
      ElectiveSeatsController.changeSeat(JSON.serialize(first));
      // Through an AI, the second goes in too.
      List<Object> over = move('Synthetic Camper 2', 'Archery');
      List<String> read = ElectiveRunSeats.read(AgentElectivesTestData.runId)
        .overSeats();
      Test.stopTest();
      Assert.areEqual(200, over[0], String.valueOf(over[1]));
      Assert.areEqual(
        'Moved Synthetic Camper 2 to Archery, locked. ' +
        'Archery is over its seats on Monday, Period 1: 2 of 1.',
        over[1]
      );
      Assert.areEqual(
        new List<String>{
          'Archery is over its seats on Monday, Period 1: 2 of 1.'
        },
        read,
        'the screen\'s read shows it over'
      );
      for (Assignment__c seat : AgentElectivesTestData.seats()) {
        Assert.areEqual(
          AgentElectivesTestData.ids.get('Archery'),
          seat.Offering__c
        );
        Assert.isTrue(seat.Locked__c && seat.ByHand__c, 'a locked hand move');
      }
    }
  }

  // ELECT-4.5, CORE-6.22: a run read for one seat (an AI's move or lock) holds that day's seats
  // only, so it refuses to list what is over or to be shown, rather than leave the other days out.
  @IsTest
  static void aRunReadForOneSeatNeverListsTheWholeRun() {
    System.runAs(TestData.scheduler()) {
      dramaAndOneArcherySeat();
      Test.startTest();
      ElectiveRunSeats oneSeat = ElectiveRunSeats.forOneSeat(
        AgentElectivesTestData.runId
      );
      oneSeat.readDay(AgentElectivesTestData.MONDAY);
      List<String> refused = new List<String>();
      try {
        oneSeat.overSeats();
      } catch (IllegalArgumentException e) {
        refused.add('over');
      }
      try {
        oneSeat.view();
      } catch (IllegalArgumentException e) {
        refused.add('view');
      }
      List<String> whole = ElectiveRunSeats.read(AgentElectivesTestData.runId)
        .overSeats();
      Test.stopTest();
      Assert.areEqual(new List<String>{ 'over', 'view' }, refused);
      Assert.isNotNull(whole, 'a whole run still lists');
    }
  }

  // API-1.68: an offering over its seats (its seats lowered after Assign) is said in the read,
  // as the screen's "over Seats" problem shows it.
  @IsTest
  static void theSeatsReadSaysAnOfferingOverItsSeats() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      List<Object> seats = AgentElectivesTestData.everyoneInDrama();
      for (Object each : seats) {
        ((Map<String, Object>) each)
          .put('offeringId', AgentElectivesTestData.ids.get('Archery'));
      }
      ElectiveSeatSaves.AssignRequest request = new ElectiveSeatSaves.AssignRequest();
      request.runId = AgentElectivesTestData.runId;
      request.revision = AgentElectivesTestData.revision();
      request.seats = (List<ElectiveSeatSaves.SeatIn>) JSON.deserialize(
        JSON.serialize(seats),
        List<ElectiveSeatSaves.SeatIn>.class
      );
      ElectiveSeatsController.assignSeats(JSON.serialize(request));
      Database.update(
        new Offering__c(
          Id = AgentElectivesTestData.ids.get('Archery'),
          Seats__c = 1
        ),
        AccessLevel.USER_MODE
      );
      Test.startTest();
      List<Object> read = AgentElectivesTestData.send(
        'elective_seats_now',
        'GET',
        AgentElectivesTestData.asked(new Map<String, Object>())
      );
      Test.stopTest();
      Assert.areEqual(200, read[0], String.valueOf(read[1]));
      Assert.isTrue(
        String.valueOf(read[1])
          .contains('Archery is over its seats on Monday, Period 1: 2 of 1.'),
        String.valueOf(read[1])
      );
    }
  }

  // ELECT-4.1: 0 seats is no limit, so no one is over it, and that is said, as the screen shows it.
  @IsTest
  static void theSeatsReadNeverSaysAnOfferingWithNoSeatsSetIsOver() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      List<Object> seats = AgentElectivesTestData.everyoneInDrama();
      for (Object each : seats) {
        ((Map<String, Object>) each)
          .put('offeringId', AgentElectivesTestData.ids.get('Archery'));
      }
      ElectiveSeatSaves.AssignRequest request = new ElectiveSeatSaves.AssignRequest();
      request.runId = AgentElectivesTestData.runId;
      request.revision = AgentElectivesTestData.revision();
      request.seats = (List<ElectiveSeatSaves.SeatIn>) JSON.deserialize(
        JSON.serialize(seats),
        List<ElectiveSeatSaves.SeatIn>.class
      );
      ElectiveSeatsController.assignSeats(JSON.serialize(request));
      Database.update(
        new Offering__c(
          Id = AgentElectivesTestData.ids.get('Archery'),
          Seats__c = 0
        ),
        AccessLevel.USER_MODE
      );
      Test.startTest();
      List<Object> read = AgentElectivesTestData.send(
        'elective_seats_now',
        'GET',
        AgentElectivesTestData.asked(new Map<String, Object>())
      );
      Test.stopTest();
      Assert.areEqual(200, read[0], String.valueOf(read[1]));
      Assert.isFalse(
        String.valueOf(read[1]).contains('over its seats'),
        String.valueOf(read[1])
      );
      // ...and that it has none set is said, as the screen's "needs its seats chosen" says it.
      Assert.isTrue(
        String.valueOf(read[1])
          .contains(
            'Choose how many seats "Archery" has: none are set, so it is seated with no limit.'
          ),
        String.valueOf(read[1])
      );
    }
  }

  // ELECT-4.1: 0 seats is no limit, so a move into it is never full, and that is said.
  @IsTest
  static void aMoveIntoAnOfferingWithNoSeatsSetIsNeverFull() {
    System.runAs(TestData.scheduler()) {
      dramaAndOneArcherySeat();
      Database.update(
        new Offering__c(
          Id = AgentElectivesTestData.ids.get('Archery'),
          Seats__c = 0
        ),
        AccessLevel.USER_MODE
      );
      Test.startTest();
      List<Object> moved = move('Synthetic Camper 1', 'Archery');
      Test.stopTest();
      Assert.areEqual(200, moved[0], String.valueOf(moved[1]));
      Assert.areEqual(
        'Moved Synthetic Camper 1 to Archery, locked. ' +
        'Choose how many seats "Archery" has: none are set, so it is seated with no limit.',
        moved[1]
      );
    }
  }

  // API-1.68: a camper with no seat yet at that time gets one by the move, made by hand and
  // locked, through the door's own web address.
  @IsTest
  static void aMoveGivesACamperWithNoSeatALockedOne() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      Decimal seen = AgentElectivesTestData.revision();
      RestContext.request = new RestRequest();
      RestContext.request.httpMethod = 'POST';
      RestContext.request.requestBody = Blob.valueOf(
        JSON.serialize(
          AgentElectivesTestData.asked(
            new Map<String, Object>{
              'camper' => 'Synthetic Camper 1',
              'day' => 'Monday',
              'time' => 'Period 1',
              'elective' => 'Archery',
              'seen' => AgentElectivesTestData.seen(seen)
            }
          )
        )
      );
      RestContext.response = new RestResponse();
      Test.startTest();
      AgentMoveElectiveSeat.post();
      Test.stopTest();
      Map<String, Object> answer = (Map<String, Object>) JSON.deserializeUntyped(
        RestContext.response.responseBody.toString()
      );
      Assert.areEqual(
        200,
        RestContext.response.statusCode,
        String.valueOf(answer)
      );
      Assert.areEqual(
        'Moved Synthetic Camper 1 to Archery, locked.',
        answer.get('message')
      );
      List<Assignment__c> now = AgentElectivesTestData.seats();
      Assert.areEqual(1, now.size(), 'one new seat, the other camper none');
      Assert.areEqual(AgentElectivesTestData.campers[0], now[0].Camper__c);
      Assert.areEqual(
        AgentElectivesTestData.ids.get('Archery'),
        now[0].Offering__c
      );
      Assert.isTrue(now[0].Locked__c && now[0].ByHand__c, 'by hand, locked');
      Assert.isTrue(
        AgentElectivesTestData.revision() > seen,
        'the run moved on'
      );
    }
  }

  // API-1.68: a move into an elective the set holds but doesn't offer then (still proposed) is
  // refused in the screen's words, with nothing changed.
  @IsTest
  static void aMoveIntoAnElectiveNotOfferedThenIsRefusedWithNothingChanged() {
    System.runAs(TestData.scheduler()) {
      dramaAndOneArcherySeat();
      Database.update(
        new Offering__c(
          Id = AgentElectivesTestData.ids.get('Archery'),
          Proposed__c = true
        ),
        AccessLevel.USER_MODE
      );
      Decimal seen = AgentElectivesTestData.revision();
      Test.startTest();
      List<Object> refused = move('Synthetic Camper 1', 'Archery');
      Test.stopTest();
      String said = String.valueOf(refused[1]);
      Assert.areEqual(400, refused[0], said);
      Assert.isTrue(said.startsWith('That seat wasn\'t changed. '), said);
      Assert.isTrue(said.contains('not offered then'), said);
      Assert.areEqual(seen, AgentElectivesTestData.revision(), 'nothing done');
      for (Assignment__c seat : AgentElectivesTestData.seats()) {
        Assert.areEqual(
          AgentElectivesTestData.ids.get('Drama'),
          seat.Offering__c
        );
        Assert.isFalse(seat.Locked__c, 'no seat locked');
      }
    }
  }

  // ELECT-4.5: the screen's change of one seat sent without its time is refused as not sent,
  // with nothing changed.
  @IsTest
  static void aSeatChangeSentWithoutItsTimeIsNotSent() {
    System.runAs(TestData.scheduler()) {
      dramaAndOneArcherySeat();
      Decimal seen = AgentElectivesTestData.revision();
      ElectiveSeatChange.ChangeRequest noTime = new ElectiveSeatChange.ChangeRequest();
      noTime.runId = AgentElectivesTestData.runId;
      noTime.revision = seen;
      noTime.camperId = AgentElectivesTestData.campers[0];
      noTime.day = AgentElectivesTestData.MONDAY;
      noTime.offeringId = AgentElectivesTestData.ids.get('Archery');
      String screen;
      Test.startTest();
      try {
        ElectiveSeatsController.changeSeat(JSON.serialize(noTime));
      } catch (Exception e) {
        screen = ScreenErrors.words(e);
      }
      Test.stopTest();
      Assert.isNotNull(screen, 'refused');
      Assert.isTrue(
        screen.startsWith('The change could not be sent. Try again.'),
        screen
      );
      Assert.areEqual(seen, AgentElectivesTestData.revision(), 'nothing done');
      Assert.areEqual(
        AgentElectivesTestData.ids.get('Drama'),
        AgentElectivesTestData.seats()[0].Offering__c
      );
    }
  }

  private static List<Object> move(String camper, String elective) {
    return AgentElectivesTestData.send(
      'move_elective_seat',
      'POST',
      AgentElectivesTestData.asked(
        new Map<String, Object>{
          'camper' => camper,
          'day' => 'Monday',
          'time' => 'Period 1',
          'elective' => elective,
          'seen' => AgentElectivesTestData.seen(
            AgentElectivesTestData.revision()
          )
        }
      )
    );
  }
}
