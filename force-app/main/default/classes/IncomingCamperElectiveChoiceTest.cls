/**
 * camper_elective_choice, coming in (IncomingCamperElectiveChoice; docs/protocol/api.md). Every
 * batch is sent as a user holding only "Send elective choices". Synthetic data only.
 */
@IsTest
private class IncomingCamperElectiveChoiceTest {
  private static Map<String, Object> record(String first, String second) {
    return new Map<String, Object>{
      'season' => 'Summer 2026',
      'source_system' => IncomingTestData.SYSTEM_NAME,
      'camper_id' => 'SYN-1',
      'elective_set' => 'Chugim',
      'week' => 'Week 1',
      'first_choice' => first,
      'second_choice' => second
    };
  }

  private static Map<String, Object> send(List<Map<String, Object>> records) {
    return IncomingTestData.post(
      'camper_elective_choice',
      JSON.serialize(new Map<String, Object>{ 'records' => records })
    );
  }

  private static Preference__c saved(Id camperId) {
    return [
      SELECT Id, Choices__c, ImportedChoices__c
      FROM Preference__c
      WHERE Camper__c = :camperId
      WITH SYSTEM_MODE
    ];
  }

  private static String firstChoice(String stored) {
    return ((List<ChoicesImport.SheetChoice>) JSON.deserialize(
        stored,
        List<ChoicesImport.SheetChoice>.class
      ))[0]
      .n;
  }

  // API-2.1, 2.3, 2.5, 6.3: choices are saved for the camper with that system's ID, stored as the
  // choices sheet stores them; the same choices again change nothing.
  @IsTest
  static void choicesAreSavedAndTheSameAgainChangeNothing() {
    IncomingTestData camp = new IncomingTestData().withElectives();
    Camper__c maya = camp.camper('Maya Cohen', 'SYN-1');
    System.runAs(camp.sender('Send_Elective_Choices')) {
      Map<String, Object> answer = send(
        new List<Map<String, Object>>{ record('archery', 'Swim') }
      );
      Assert.areEqual('saved: Saved.', IncomingTestData.said(answer, 1));
      Assert.areEqual(
        'unchanged: Already up to date.',
        IncomingTestData.said(
          send(new List<Map<String, Object>>{ record('Archery', 'Swim') }),
          1
        )
      );
    }
    List<ChoicesImport.SheetChoice> stored = (List<ChoicesImport.SheetChoice>) JSON.deserialize(
      saved(maya.Id).Choices__c,
      List<ChoicesImport.SheetChoice>.class
    );
    Assert.areEqual(2, stored.size());
    Assert.areEqual(camp.ids.get('Archery'), stored[0].a);
    Assert.areEqual(1, stored[0].r);
    Assert.areEqual('ranked', stored[0].k);
    Assert.areEqual(camp.ids.get('Swim'), stored[1].a);
    Assert.areEqual(1, camp.imports().size());
    Assert.areEqual(
      'Elective choices from Sign-up Form',
      camp.imports()[0].Files__c
    );
  }

  // API-1.3: the Flow action and the web address give the same result for the same data.
  @IsTest
  static void aFlowActionAndTheWebAddressGiveTheSameResult() {
    IncomingTestData camp = new IncomingTestData().withElectives();
    camp.camper('Maya Cohen', 'SYN-1');
    camp.camper('Eli Stone', 'SYN-2');
    System.runAs(camp.sender('Send_Elective_Choices')) {
      IncomingCamperElectiveChoice.Record byFlow = new IncomingCamperElectiveChoice.Record();
      byFlow.season = 'Summer 2026';
      byFlow.source_system = IncomingTestData.SYSTEM_NAME;
      byFlow.camper_id = 'SYN-2';
      byFlow.elective_set = 'Chugim';
      byFlow.week = 'Week 1';
      byFlow.first_choice = 'Swim';
      byFlow.second_choice = 'Basket weaving';
      Map<String, Object> web = record('Swim', 'Basket weaving');
      Assert.areEqual(
        IncomingTestData.said(send(new List<Map<String, Object>>{ web }), 1),
        IncomingTestData.said(
          IncomingCamperElectiveChoice.camperElectiveChoice(
            new List<IncomingCamperElectiveChoice.Record>{ byFlow }
          ),
          1
        )
      );
      byFlow.second_choice = 'Archery';
      web.put('second_choice', 'Archery');
      Assert.areEqual(
        IncomingTestData.said(send(new List<Map<String, Object>>{ web }), 1),
        IncomingTestData.said(
          IncomingCamperElectiveChoice.camperElectiveChoice(
            new List<IncomingCamperElectiveChoice.Record>{ byFlow }
          ),
          1
        )
      );
    }
  }

  // API-4.1: choices a person changed are never overwritten: the incoming ones are kept beside
  // them, the sender is told, and a person is asked on Roots.
  @IsTest
  static void aPersonsChangeIsKeptAndTheIncomingKeptBesideIt() {
    IncomingTestData camp = new IncomingTestData().withElectives();
    Camper__c maya = camp.camper('Maya Cohen', 'SYN-1');
    System.runAs(camp.sender('Send_Elective_Choices')) {
      send(new List<Map<String, Object>>{ record('Archery', 'Swim') });
    }
    Preference__c had = saved(maya.Id);
    String byHand = had.ImportedChoices__c.replace('"r":1', '"r":3');
    Database.update(
      new Preference__c(
        Id = had.Id,
        Choices__c = byHand,
        ManualChange__c = true
      ),
      AccessLevel.SYSTEM_MODE
    );
    System.runAs(camp.sender('Send_Elective_Choices')) {
      Assert.areEqual(
        'saved: A person changed these choices in Shoresh, so theirs are kept. These are kept beside them for a person to look at.',
        IncomingTestData.said(
          send(new List<Map<String, Object>>{ record('Swim', 'Archery') }),
          1
        )
      );
    }
    Preference__c after = saved(maya.Id);
    Assert.areEqual(byHand, after.Choices__c, 'The person\'s choices stay');
    Assert.areEqual('Swim', firstChoice(after.ImportedChoices__c));
    Map<String, Object> question = (Map<String, Object>) ((List<Object>) JSON.deserializeUntyped(
      camp.imports()[0].Open__c
    ))[0];
    Assert.areEqual('incoming|choices|' + had.Id, question.get('key'));
    Assert.isTrue(
      ((String) question.get('title'))
        .startsWith(
          'Maya Cohen\'s choices for Chugim · Week 1 were changed in Shoresh'
        )
    );
  }

  // ELECT-2.6, API-4.1: choices a person changed, with nothing marking them so, are kept alike by
  // an outside system and by a choices sheet; each keeps what it brought beside them.
  @IsTest
  static void aHandChangedCamperIsKeptAlikeByAnOutsideSystemAndAChoicesSheet() {
    IncomingTestData camp = new IncomingTestData().withElectives();
    Camper__c maya = camp.camper('Maya Cohen', 'SYN-1');
    System.runAs(camp.sender('Send_Elective_Choices')) {
      send(new List<Map<String, Object>>{ record('Archery', 'Swim') });
    }
    Preference__c had = saved(maya.Id);
    String byHand = had.ImportedChoices__c.replace('"r":1', '"r":3');
    Database.update(
      new Preference__c(Id = had.Id, Choices__c = byHand),
      AccessLevel.SYSTEM_MODE
    );

    System.runAs(camp.sender('Send_Elective_Choices')) {
      Assert.areEqual(
        'saved: A person changed these choices in Shoresh, so theirs are kept. These are kept beside them for a person to look at.',
        IncomingTestData.said(
          send(new List<Map<String, Object>>{ record('Swim', 'Archery') }),
          1
        )
      );
    }
    Assert.areEqual(byHand, saved(maya.Id).Choices__c, 'Kept by the system');

    ChoicesImport.Request sheet = new ChoicesImport.Request();
    sheet.seasonId = camp.season.Id;
    sheet.electiveSetId = camp.run.ElectiveSet__c;
    sheet.weekId = camp.ids.get('Week 1');
    sheet.scheduleId = camp.run.Schedule__c;
    sheet.runRevision = [
      SELECT Revision__c
      FROM ElectiveRun__c
      WHERE Id = :camp.run.Id
      WITH SYSTEM_MODE
    ]
    .Revision__c;
    ChoicesImport.SheetCamper row = new ChoicesImport.SheetCamper();
    row.row = 2;
    row.name = 'Maya Cohen';
    ChoicesImport.SheetChoice swim = new ChoicesImport.SheetChoice();
    swim.n = 'Swim';
    swim.a = camp.ids.get('Swim');
    swim.r = 1;
    swim.k = 'ranked';
    row.choices.add(swim);
    sheet.campers.add(row);
    System.runAs(camp.sender('Shoresh_Scheduler')) {
      ChoicesImport.Check check = ChoicesImportController.checkChoices(
        JSON.serialize(sheet)
      );
      Assert.areEqual(new List<Integer>{ 0 }, check.handChanged);
      Assert.areEqual(
        1,
        ChoicesImportController.bringInChoices(JSON.serialize(sheet)).handKept
      );
    }
    Preference__c after = saved(maya.Id);
    Assert.areEqual(byHand, after.Choices__c, 'Kept by the sheet');
    Assert.areEqual('Swim', firstChoice(after.ImportedChoices__c));
    Assert.areEqual(1, CamperChoices.read(after.ImportedChoices__c).size());
  }

  // API-2.5: choices older than the last taken for that camper are ignored, and said.
  @IsTest
  static void olderChoicesAreIgnored() {
    IncomingTestData camp = new IncomingTestData().withElectives();
    Camper__c maya = camp.camper('Maya Cohen', 'SYN-1');
    Map<String, Object> newer = record('Archery', 'Swim');
    newer.put('changed_at', '2026-06-02T10:00:00Z');
    Map<String, Object> older = record('Swim', 'Archery');
    older.put('changed_at', '2026-06-01T10:00:00Z');
    System.runAs(camp.sender('Send_Elective_Choices')) {
      send(new List<Map<String, Object>>{ newer });
      Assert.areEqual(
        'unchanged: Ignored: Shoresh already has later choices for this camper.',
        IncomingTestData.said(send(new List<Map<String, Object>>{ older }), 1)
      );
    }
    Assert.areEqual('Archery', firstChoice(saved(maya.Id).Choices__c));
  }

  // API-6.3: a choice not offered, a camper Shoresh doesn't have, or final seats are problems,
  // said plainly; nothing is saved for them.
  @IsTest
  static void problemsAreSaidPlainly() {
    IncomingTestData camp = new IncomingTestData().withElectives();
    camp.camper('Maya Cohen', 'SYN-1');
    Map<String, Object> stranger = record('Swim', null);
    stranger.put('camper_id', 'SYN-404');
    System.runAs(camp.sender('Send_Elective_Choices')) {
      Map<String, Object> answer = send(
        new List<Map<String, Object>>{
          record('Archery', 'Basket weaving'),
          stranger
        }
      );
      Assert.areEqual(
        'problem: "Basket weaving" is not offered in Chugim. Use the activity\'s name as Shoresh has it.',
        IncomingTestData.said(answer, 1)
      );
      Assert.areEqual(
        'problem: ' + IncomingCampers.notFound(),
        IncomingTestData.said(answer, 2)
      );
    }
    Database.update(
      new ElectiveRun__c(Id = camp.run.Id, Status__c = 'Final'),
      AccessLevel.SYSTEM_MODE
    );
    System.runAs(camp.sender('Send_Elective_Choices')) {
      Assert.areEqual(
        'problem: Seats for Chugim · Week 1 are final, so choices were not changed.',
        IncomingTestData.said(
          send(new List<Map<String, Object>>{ record('Swim', null) }),
          1
        )
      );
    }
    Assert.areEqual(
      0,
      [SELECT COUNT() FROM Preference__c WITH SYSTEM_MODE],
      'Nothing saved'
    );
    Assert.areEqual(0, camp.imports().size(), 'Nothing recorded');
  }

  // API-6.3, API-1.25: a record that names a week but no elective set is that record's problem,
  // said plainly; the rest of the batch is still kept (review of #645, A1).
  @IsTest
  static void aRecordWithNoElectiveSetIsRefusedAndTheRestKept() {
    IncomingTestData camp = new IncomingTestData().withElectives();
    camp.camper('Maya Cohen', 'SYN-1');
    camp.camper('Noa Levi', 'SYN-2');
    Map<String, Object> noSet = record('Swim', null);
    noSet.remove('elective_set');
    Map<String, Object> other = record('Swim', null);
    other.put('camper_id', 'SYN-2');
    Map<String, Object> answer;
    System.runAs(camp.sender('Send_Elective_Choices')) {
      answer = send(new List<Map<String, Object>>{ noSet, other });
    }
    Assert.areEqual(
      'problem: Say which elective set (elective_set) and which week (week).',
      IncomingTestData.said(answer, 1)
    );
    Assert.isTrue(
      IncomingTestData.said(answer, 2).startsWith('saved'),
      IncomingTestData.said(answer, 2)
    );
  }

  // API-6.3, API-1.25: a choice is found among what the set offers as every name is found
  // (FoundByName): "Archery" spelled so is Archery beside "ARCHERY!"; a name both read as is that
  // record's problem, naming both, never one picked; the rest of the batch is kept.
  @IsTest
  static void aChoiceTwoOfferingsReadAsIsAskedNamingBoth() {
    IncomingTestData camp = new IncomingTestData().withElectives();
    Camper__c maya = camp.camper('Maya Cohen', 'SYN-1');
    camp.camper('Noa Levi', 'SYN-2');
    Activity__c shouty = ShoreshTestData.activity(
      camp.season.Id,
      'ARCHERY!',
      null
    );
    Database.insert(shouty, AccessLevel.SYSTEM_MODE);
    Database.insert(
      new Offering__c(
        ElectiveSet__c = camp.run.ElectiveSet__c,
        Activity__c = shouty.Id,
        Seats__c = 10
      ),
      AccessLevel.SYSTEM_MODE
    );
    Map<String, Object> other = record('archery', null);
    other.put('camper_id', 'SYN-2');
    Map<String, Object> answer;
    System.runAs(camp.sender('Send_Elective_Choices')) {
      answer = send(
        new List<Map<String, Object>>{ record('Archery', 'Swim'), other }
      );
    }
    Assert.isTrue(
      IncomingTestData.said(answer, 1).startsWith('saved'),
      IncomingTestData.said(answer, 1)
    );
    Assert.areEqual(
      'problem: "Archery" and "ARCHERY!" are both activities with that name, so Shoresh can\'t tell which you mean. Use the activity\'s name exactly as Shoresh has it.',
      IncomingTestData.said(answer, 2)
    );
    Assert.areEqual(
      camp.ids.get('Archery'),
      ((List<ChoicesImport.SheetChoice>) JSON.deserialize(
          saved(maya.Id).Choices__c,
          List<ChoicesImport.SheetChoice>.class
        ))[0]
        .a
    );
  }

  // API-6.4: an elective set and week with no choices brought in yet: the refusal says the one step
  // a person takes first, on the Elective seats screen; nothing is saved.
  @IsTest
  static void choicesBeforeAnyAreBroughtInSayWhatToDoFirst() {
    IncomingTestData camp = new IncomingTestData().withElectives();
    camp.camper('Maya Cohen', 'SYN-1');
    Database.delete(camp.run, AccessLevel.SYSTEM_MODE);
    Map<String, Object> unknown = record('Swim', null);
    unknown.put('elective_set', 'Bechirot');
    System.runAs(camp.sender('Send_Elective_Choices')) {
      Map<String, Object> answer = send(
        new List<Map<String, Object>>{ record('Archery', 'Swim'), unknown }
      );
      Assert.areEqual(
        'problem: No choices imported for Chugim in Week 1 yet, so Shoresh has nowhere to keep these. A person imports them once on the Elective seats screen (choose Chugim and Week 1, then Import choices); after that, send these again.',
        IncomingTestData.said(answer, 1)
      );
      Assert.areEqual(
        'problem: There is no elective set "Bechirot" in "Week 1" in this season.',
        IncomingTestData.said(answer, 2)
      );
    }
    Assert.areEqual(
      0,
      [SELECT COUNT() FROM Preference__c WITH SYSTEM_MODE],
      'Nothing saved'
    );
  }

  // ELECT-2.5: choices sent for a run on a saved version (last year's imported one, from before
  // the rule) are refused as the screen refuses them, naming the one thing to do; nothing is saved.
  @IsTest
  static void choicesForARunOnASavedVersionAreRefusedAsOnTheScreen() {
    IncomingTestData camp = new IncomingTestData().withElectives();
    camp.camper('Maya Cohen', 'SYN-1');
    Database.update(
      new ElectiveRun__c(
        Id = camp.run.Id,
        Schedule__c = ShoreshTestData.version(
            camp.ids.get('Main'),
            camp.ids.get('Week 1'),
            'Last summer'
          )
          .Id
      ),
      AccessLevel.SYSTEM_MODE
    );
    System.runAs(camp.sender('Send_Elective_Choices')) {
      Map<String, Object> answer = send(
        new List<Map<String, Object>>{ record('Archery', 'Swim') }
      );
      Assert.areEqual(
        'problem: Restore a saved version or build Week 1 first.',
        IncomingTestData.said(answer, 1)
      );
    }
    Assert.areEqual(
      0,
      [SELECT COUNT() FROM Preference__c WITH SYSTEM_MODE],
      'Nothing saved'
    );
  }

  // ELECT-2.5: a run left on a saved version beside one on the current schedule: choices go to
  // the current one.
  @IsTest
  static void choicesGoToTheRunOnTheCurrentScheduleNotOneOnASavedVersion() {
    IncomingTestData camp = new IncomingTestData().withElectives();
    Camper__c maya = camp.camper('Maya Cohen', 'SYN-1');
    ElectiveRun__c old = camp.run.clone(false, true, false, false);
    old.Schedule__c = ShoreshTestData.version(
        camp.ids.get('Main'),
        camp.ids.get('Week 1'),
        'Last summer'
      )
      .Id;
    // Named to sort first, so the old run would be found first.
    old.Name = 'A Chugim · Week 1';
    Database.insert(old, AccessLevel.SYSTEM_MODE);
    System.runAs(camp.sender('Send_Elective_Choices')) {
      Map<String, Object> answer = send(
        new List<Map<String, Object>>{ record('Archery', 'Swim') }
      );
      Assert.areEqual('saved: Saved.', IncomingTestData.said(answer, 1));
    }
    Assert.areEqual(
      camp.run.Id,
      [
        SELECT ElectiveRun__c
        FROM Preference__c
        WHERE Camper__c = :maya.Id
        WITH SYSTEM_MODE
      ]
      .ElectiveRun__c
    );
  }

  // API-4.4: only "Send elective choices" sends choices.
  @IsTest
  static void anotherPieceCannotSendChoices() {
    IncomingTestData camp = new IncomingTestData().withElectives();
    camp.camper('Maya Cohen', 'SYN-1');
    System.runAs(camp.sender('Send_Camper_Groups')) {
      IncomingCamperElectiveChoice.Record byFlow = new IncomingCamperElectiveChoice.Record();
      byFlow.season = 'Summer 2026';
      byFlow.source_system = IncomingTestData.SYSTEM_NAME;
      byFlow.camper_id = 'SYN-1';
      byFlow.elective_set = 'Chugim';
      byFlow.week = 'Week 1';
      byFlow.first_choice = 'Swim';
      Assert.areEqual(
        'problem: This connection can\'t send elective choices. A Salesforce admin can give it the "Send elective choices" permission set.',
        IncomingTestData.said(
          IncomingCamperElectiveChoice.camperElectiveChoice(
            new List<IncomingCamperElectiveChoice.Record>{ byFlow }
          ),
          1
        )
      );
    }
    Assert.areEqual(0, [SELECT COUNT() FROM Preference__c WITH SYSTEM_MODE]);
  }
}
