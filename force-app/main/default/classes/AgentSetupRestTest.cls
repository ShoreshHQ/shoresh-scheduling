/**
 * The rest of Camp Setup through an agent or the command line (docs/protocol/api.md API-1.51,
 * API-1.52, API-1.53 to API-1.55, and API-1.49/API-1.50's notes and groups that fit), on GeneratedTestData's synthetic
 * camp: each the screen's own save, refused with nothing saved when what the AI saw has changed.
 */
@IsTest
private class AgentSetupRestTest {
  private static String seasonName() {
    return [
      SELECT Name
      FROM Season__c
      WHERE Id = :GeneratedTestData.ids.get('Season')
      WITH SYSTEM_MODE
    ]
    .Name;
  }

  private static Id groupNamed(String name) {
    return [
      SELECT Id
      FROM Group__c
      WHERE
        Name = :name
        AND Division__r.Program__r.Season__c = :GeneratedTestData.ids.get(
          'Season'
        )
      WITH SYSTEM_MODE
      LIMIT 1
    ]
    .Id;
  }

  // API-1.51, API-1.103: screen over AI. The details panel was opened (Swim: Group A, no notes),
  // then the AI chose Group B. The stale panel's notes save leaves who can do it as the AI left it,
  // and its own change of who can do it is answered with theirs, nothing saved.
  @IsTest
  static void aStaleDetailsPanelNeverOverwritesWhatTheAiChose() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      String season = seasonName();
      Id swim = GeneratedTestData.ids.get('Swim');
      List<Id> panelSawWho = new List<Id>{ groupNamed('Group A') };
      Test.startTest();
      List<Object> ai = AgentAskFirstTestCalls.ask(
        new AgentChangeActivityRules(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'name' => 'Swim',
          'fields' => new Map<String, Object>{
            'who_can_do_it' => new List<String>{ 'Group B' }
          },
          'seen' => new Map<String, Object>{ 'who_can_do_it' => '["Group A"]' }
        }
      );
      RowSaves.Result notes = ActivitiesController.saveActivityDetails(
        new Activity__c(Id = swim, Notes__c = 'Towels'),
        null,
        SeenSaves.ticket(new Activity__c(Id = swim, Notes__c = null), null)
      );
      RowSaves.Result who = ActivitiesController.saveActivityDetails(
        new Activity__c(Id = swim),
        new List<Id>{ groupNamed('Group A'), groupNamed('Group C') },
        SeenSaves.ticket(new Activity__c(Id = swim), panelSawWho)
      );
      Test.stopTest();
      Assert.areEqual(200, ai[0], String.valueOf(ai[1]));
      Assert.isTrue(notes.saved(), 'Notes alone don\'t touch who can do it');
      Assert.isFalse(who.saved());
      Assert.areEqual(new List<Id>{ groupNamed('Group B') }, who.theirWho);
      List<ActivityEligibility__c> rows = [
        SELECT Group__c
        FROM ActivityEligibility__c
        WHERE Activity__c = :swim
        WITH SYSTEM_MODE
      ];
      Assert.areEqual(1, rows.size(), 'What the AI chose stays');
      Assert.areEqual(groupNamed('Group B'), rows[0].Group__c);
      Assert.areEqual(
        'Towels',
        [SELECT Notes__c FROM Activity__c WHERE Id = :swim WITH SYSTEM_MODE]
        .Notes__c
      );
    }
  }

  @IsTest
  static void activityRulesAreTheDetailsPanelsSave() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      String season = seasonName();
      Id swim = GeneratedTestData.ids.get('Swim');
      Test.startTest();
      List<Object> read = AgentAskFirstTestCalls.ask(
        new AgentReadActivityRules(),
        'GET',
        new Map<String, Object>{ 'season' => season, 'name' => 'swim' }
      );
      List<Object> changed = AgentAskFirstTestCalls.ask(
        new AgentChangeActivityRules(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'name' => 'Swim',
          'fields' => new Map<String, Object>{
            'who_can_do_it' => new List<String>{ 'Group B', 'juniors' },
            'same_division_only' => 'yes',
            'notes' => 'Bring towels\nand goggles'
          },
          'seen' => new Map<String, Object>{
            'who_can_do_it' => '["Group A"]',
            'same_division_only' => 'No',
            'notes' => '(blank)'
          }
        }
      );
      // Read back as one line; sent back so, it is what was seen (line breaks and all).
      List<Object> again = AgentAskFirstTestCalls.ask(
        new AgentChangeActivityRules(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'name' => 'Swim',
          'fields' => new Map<String, Object>{
            'early_week_count' => '1',
            'early_week_by_day' => 'Wednesday'
          },
          'seen' => new Map<String, Object>{
            'early_week_count' => '(blank)',
            'early_week_by_day' => '(blank)'
          }
        }
      );
      List<Object> notesAgain = AgentAskFirstTestCalls.ask(
        new AgentChangeActivityRules(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'name' => 'Swim',
          'fields' => new Map<String, Object>{ 'notes' => 'Towels' },
          'seen' => new Map<String, Object>{
            'notes' => 'Bring towels and goggles'
          }
        }
      );
      // The director changed who can do it on the panel since the AI read it.
      update as user new Activity__c(Id = swim, SameDivisionOnly__c = false);
      List<Object> stale = AgentAskFirstTestCalls.ask(
        new AgentChangeActivityRules(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'name' => 'Swim',
          'fields' => new Map<String, Object>{ 'same_division_only' => 'yes' },
          'seen' => new Map<String, Object>{ 'same_division_only' => 'yes' }
        }
      );
      List<Object> casing = AgentAskFirstTestCalls.ask(
        new AgentChangeActivityRules(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'name' => 'Swim',
          'fields' => new Map<String, Object>{ 'notes' => 'x' },
          'seen' => new Map<String, Object>{ 'notes' => 'towels' }
        }
      );
      List<Object> unseen = AgentAskFirstTestCalls.ask(
        new AgentChangeActivityRules(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'name' => 'Swim',
          'fields' => new Map<String, Object>{ 'notes' => 'x' }
        }
      );
      List<Object> nobody = AgentAskFirstTestCalls.ask(
        new AgentChangeActivityRules(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'name' => 'Swim',
          'fields' => new Map<String, Object>{
            'who_can_do_it' => new List<String>{ 'Lake' }
          },
          'seen' => new Map<String, Object>{
            'who_can_do_it' => new List<String>{ 'Juniors', 'Group B' }
          }
        }
      );
      Test.stopTest();
      Assert.areEqual(200, read[0], String.valueOf(read[1]));
      Assert.areEqual(
        'The activity "Swim" details hold who_can_do_it: ["Group A"]; who_leads_it: nobody; when_it_runs: whenever; same_division_only: no; early_week_count: (blank); early_week_by_day: (blank); notes: (blank). Send these back as seen when changing them.',
        read[1]
      );
      Assert.areEqual(200, changed[0], String.valueOf(changed[1]));
      Assert.areEqual(
        'Changed the activity "Swim": who can do it Group B, juniors, same division only yes, notes Bring towels and goggles.',
        changed[1]
      );
      Assert.areEqual(
        2,
        [
          SELECT COUNT()
          FROM ActivityEligibility__c
          WHERE Activity__c = :swim
          WITH SYSTEM_MODE
        ]
      );
      Assert.areEqual(200, again[0], String.valueOf(again[1]));
      Assert.areEqual(200, notesAgain[0], String.valueOf(notesAgain[1]));
      Activity__c now = [
        SELECT Notes__c, EarlyWeekCount__c, EarlyWeekByDay__c
        FROM Activity__c
        WHERE Id = :swim
        WITH SYSTEM_MODE
      ];
      Assert.areEqual('Towels', now.Notes__c);
      Assert.areEqual(1, now.EarlyWeekCount__c);
      Assert.areEqual('Wednesday', now.EarlyWeekByDay__c);
      Assert.areEqual(
        2,
        [
          SELECT COUNT()
          FROM ActivityEligibility__c
          WHERE Activity__c = :swim
          WITH SYSTEM_MODE
        ],
        'Who can do it stays when only rules change.'
      );
      Assert.areEqual(409, stale[0], String.valueOf(stale[1]));
      Assert.areEqual(
        'Someone else changed "Swim" since, so nothing was saved. Read it again in Shoresh.',
        stale[1]
      );
      Assert.areEqual(
        409,
        casing[0],
        'Notes are compared with their capitals.'
      );
      Assert.areEqual(400, unseen[0]);
      Assert.isTrue(
        String.valueOf(unseen[1])
          .startsWith(
            'Say what each field held when you read it (seen: notes)'
          ),
        String.valueOf(unseen[1])
      );
      Assert.areEqual(400, nobody[0]);
      Assert.isTrue(
        String.valueOf(nobody[1])
          .startsWith(
            'There is no division or group called "Lake" that you can see.'
          ),
        String.valueOf(nobody[1])
      );
    }
  }

  // API-1.51, API-1.25: a box of When it runs is found as every name is found (FoundByName): with
  // a time block "Lunch!" beside "Lunch", "Lunch, Monday" is the one spelled so, and a name both
  // read as is asked about, naming both, never the last one read (review of #645, A8).
  @IsTest
  static void aBoxNamedLikeAnotherIsTheOneSpelledSoOrAsked() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      TestData.timeBlock(GeneratedTestData.ids.get('Main'), 'Lunch!', 15);
      String season = seasonName();
      Test.startTest();
      List<Object> exact = AgentAskFirstTestCalls.ask(
        new AgentChangeActivityRules(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'name' => 'Swim',
          'fields' => new Map<String, Object>{
            'when_it_runs' => new List<String>{ 'Lunch, Monday' }
          },
          'seen' => new Map<String, Object>{ 'when_it_runs' => 'whenever' }
        }
      );
      List<Object> both = AgentAskFirstTestCalls.ask(
        new AgentChangeActivityRules(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'name' => 'Swim',
          'fields' => new Map<String, Object>{
            'when_it_runs' => new List<String>{ 'LUNCH, monday' }
          },
          'seen' => new Map<String, Object>{
            'when_it_runs' => '["Lunch, Monday"]'
          }
        }
      );
      Test.stopTest();
      Assert.areEqual(200, exact[0], String.valueOf(exact[1]));
      Assert.areEqual(
        'Changed the activity "Swim": when it runs ["Lunch, Monday"].',
        exact[1]
      );
      Assert.areEqual(400, both[0], String.valueOf(both[1]));
      Assert.isTrue(
        String.valueOf(both[1])
          .contains(
            '"Lunch!, Monday" and "Lunch, Monday" are both boxes of When it runs with that name, so Shoresh can\'t tell which you mean.'
          ),
        String.valueOf(both[1])
      );
    }
  }

  // API-1.51 (ADR 0031 piece A): when it runs, read and changed as the panel's grid has it.
  @IsTest
  static void whenItRunsIsTheDetailsPanelsGrid() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      String season = seasonName();
      Id swim = GeneratedTestData.ids.get('Swim');
      Test.startTest();
      List<Object> changed = AgentAskFirstTestCalls.ask(
        new AgentChangeActivityRules(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'name' => 'Swim',
          'fields' => new Map<String, Object>{
            'when_it_runs' => new List<String>{
              'lunch, monday',
              'Period 2, Tuesday'
            }
          },
          'seen' => new Map<String, Object>{ 'when_it_runs' => 'whenever' }
        }
      );
      List<Object> read = AgentAskFirstTestCalls.ask(
        new AgentReadActivityRules(),
        'GET',
        new Map<String, Object>{ 'season' => season, 'name' => 'Swim' }
      );
      // Seen in another order and case is what was read.
      List<Object> back = AgentAskFirstTestCalls.ask(
        new AgentChangeActivityRules(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'name' => 'Swim',
          'fields' => new Map<String, Object>{ 'when_it_runs' => 'whenever' },
          'seen' => new Map<String, Object>{
            'when_it_runs' => '["Period 2, Tuesday", "Lunch, Monday"]'
          }
        }
      );
      List<Object> stale = AgentAskFirstTestCalls.ask(
        new AgentChangeActivityRules(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'name' => 'Swim',
          'fields' => new Map<String, Object>{
            'when_it_runs' => new List<String>{ 'Lunch, Monday' }
          },
          'seen' => new Map<String, Object>{
            'when_it_runs' => '["Lunch, Monday"]'
          }
        }
      );
      List<Object> noBox = AgentAskFirstTestCalls.ask(
        new AgentChangeActivityRules(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'name' => 'Swim',
          'fields' => new Map<String, Object>{
            'when_it_runs' => new List<String>{ 'Lunch, Sunday' }
          },
          'seen' => new Map<String, Object>{ 'when_it_runs' => 'whenever' }
        }
      );
      Test.stopTest();
      Assert.areEqual(200, changed[0], String.valueOf(changed[1]));
      Assert.areEqual(
        'Changed the activity "Swim": when it runs ["Lunch, Monday","Period 2, Tuesday"].',
        changed[1]
      );
      Assert.isTrue(
        String.valueOf(read[1])
          .contains(
            'when_it_runs: ["Lunch, Monday","Period 2, Tuesday"]; same_division_only'
          ),
        String.valueOf(read[1])
      );
      Assert.areEqual(200, back[0], String.valueOf(back[1]));
      Assert.areEqual(
        0,
        [
          SELECT COUNT()
          FROM ActivityOffTime__c
          WHERE Activity__c = :swim
          WITH SYSTEM_MODE
        ],
        'Whenever: every box ticked again'
      );
      Assert.areEqual(409, stale[0], String.valueOf(stale[1]));
      Assert.areEqual(400, noBox[0], String.valueOf(noBox[1]));
      Assert.isTrue(
        String.valueOf(noBox[1])
          .contains('When it runs has no box "Lunch, Sunday"'),
        String.valueOf(noBox[1])
      );
    }
  }

  // API-1.158 (ADR 0031 piece B): the Staff list, added, renamed and noted as Camp Setup does.
  @IsTest
  static void staffAreASetupListLikeLocations() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      String season = seasonName();
      Test.startTest();
      List<Object> added = AgentAskFirstTestCalls.ask(
        new AgentAddSetup(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'kind' => 'staff member',
          'name' => 'Dana',
          'fields' => new Map<String, Object>{ 'notes' => 'Archery certified' }
        }
      );
      List<Object> renamed = AgentAskFirstTestCalls.ask(
        new AgentRenameSetup(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'kind' => 'staff member',
          'name' => 'Dana',
          'new_name' => 'Dana Levi'
        }
      );
      List<Object> read = AgentAskFirstTestCalls.ask(
        new AgentReadSetup(),
        'GET',
        new Map<String, Object>{
          'season' => season,
          'kind' => 'staff member',
          'name' => 'Dana Levi'
        }
      );
      Test.stopTest();
      Assert.areEqual(200, added[0], String.valueOf(added[1]));
      Assert.areEqual(200, renamed[0], String.valueOf(renamed[1]));
      Assert.areEqual(200, read[0], String.valueOf(read[1]));
      Assert.isTrue(
        String.valueOf(read[1]).contains('Archery certified'),
        String.valueOf(read[1])
      );
      StaffMember__c dana = [
        SELECT Name, Notes__c, Season__c
        FROM StaffMember__c
        WITH SYSTEM_MODE
      ];
      Assert.areEqual('Dana Levi', dana.Name);
      Assert.areEqual(GeneratedTestData.ids.get('Season'), dana.Season__c);
    }
  }

  // API-1.159 (ADR 0031 piece B): who leads it, read and changed as the panel's ticks have it.
  @IsTest
  static void whoLeadsItIsTheDetailsPanelsTicks() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      String season = seasonName();
      Id seasonId = GeneratedTestData.ids.get('Season');
      Database.insert(
        new List<StaffMember__c>{
          new StaffMember__c(
            Season__c = seasonId,
            Name = 'Eli',
            SortOrder__c = 2
          ),
          new StaffMember__c(
            Season__c = seasonId,
            Name = 'Dana',
            SortOrder__c = 1
          )
        },
        AccessLevel.USER_MODE
      );
      Id swim = GeneratedTestData.ids.get('Swim');
      Test.startTest();
      List<Object> changed = AgentAskFirstTestCalls.ask(
        new AgentChangeActivityRules(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'name' => 'Swim',
          'fields' => new Map<String, Object>{
            'who_leads_it' => new List<String>{ 'eli', 'Dana' }
          },
          'seen' => new Map<String, Object>{ 'who_leads_it' => 'nobody' }
        }
      );
      List<Object> read = AgentAskFirstTestCalls.ask(
        new AgentReadActivityRules(),
        'GET',
        new Map<String, Object>{ 'season' => season, 'name' => 'Swim' }
      );
      List<Object> stale = AgentAskFirstTestCalls.ask(
        new AgentChangeActivityRules(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'name' => 'Swim',
          'fields' => new Map<String, Object>{ 'who_leads_it' => 'nobody' },
          'seen' => new Map<String, Object>{ 'who_leads_it' => '["Dana"]' }
        }
      );
      List<Object> stranger = AgentAskFirstTestCalls.ask(
        new AgentChangeActivityRules(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'name' => 'Swim',
          'fields' => new Map<String, Object>{
            'who_leads_it' => new List<String>{ 'Noa' }
          },
          'seen' => new Map<String, Object>{
            'who_leads_it' => '["Eli", "Dana"]'
          }
        }
      );
      Test.stopTest();
      Assert.areEqual(200, changed[0], String.valueOf(changed[1]));
      Assert.areEqual(
        'Changed the activity "Swim": who leads it Dana, Eli.',
        changed[1]
      );
      Assert.isTrue(
        String.valueOf(read[1]).contains('who_leads_it: ["Dana","Eli"];'),
        String.valueOf(read[1])
      );
      Assert.areEqual(409, stale[0], String.valueOf(stale[1]));
      Assert.areEqual(400, stranger[0], String.valueOf(stranger[1]));
      Assert.isTrue(
        String.valueOf(stranger[1])
          .contains(
            'There is no staff member called "Noa". The staff members: Dana, Eli.'
          ),
        String.valueOf(stranger[1])
      );
      Assert.areEqual(2, ActivityLeaders.now(swim).size());
    }
  }

  @IsTest
  static void fillInWeeksIsCampSetupsWithTheDatesSeen() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Id campId = [
        SELECT Camp__c
        FROM Season__c
        WHERE Id = :GeneratedTestData.ids.get('Season')
        WITH SYSTEM_MODE
      ]
      .Camp__c;
      Season__c empty = TestData.season(campId, 'Fill test summer');
      Test.startTest();
      List<Object> stale = AgentAskFirstTestCalls.ask(
        new AgentFillWeeks(),
        'POST',
        new Map<String, Object>{
          'season' => empty.Name,
          'seen' => new Map<String, Object>{
            'start_date' => '2026-06-22',
            'end_date' => '2026-08-07'
          }
        }
      );
      Integer afterStale = [
        SELECT COUNT()
        FROM Week__c
        WHERE Season__c = :empty.Id
        WITH SYSTEM_MODE
      ];
      List<Object> filled = AgentAskFirstTestCalls.ask(
        new AgentFillWeeks(),
        'POST',
        new Map<String, Object>{
          'season' => empty.Name,
          'seen' => new Map<String, Object>{
            'start_date' => '2026-06-29',
            'end_date' => '2026-08-07'
          }
        }
      );
      List<Object> twice = AgentAskFirstTestCalls.ask(
        new AgentFillWeeks(),
        'POST',
        new Map<String, Object>{
          'season' => empty.Name,
          'seen' => new Map<String, Object>{
            'start_date' => '2026-06-29',
            'end_date' => '2026-08-07'
          }
        }
      );
      Test.stopTest();
      Assert.areEqual(409, stale[0], String.valueOf(stale[1]));
      Assert.areEqual(0, afterStale);
      Assert.areEqual(200, filled[0], String.valueOf(filled[1]));
      Assert.isTrue(
        String.valueOf(filled[1])
          .startsWith(
            'Added 6 weeks from the dates of "Fill test summer": Week 1 (2026-06-29 to 2026-07-03), '
          ),
        String.valueOf(filled[1])
      );
      Assert.areEqual(400, twice[0]);
      Assert.areEqual(
        'No weeks added. This season already has weeks. Add more one at a time.',
        twice[1]
      );
    }
  }

  // API-1.49, API-1.50
  // WEEK-1.7
  @IsTest
  static void aFixedActivitysEarlierDayIsReadAndChangedByItsNumber() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Id flagpole = GeneratedTestData.ids.get('Flagpole');
      Database.update(
        new FixedActivity__c(Id = flagpole, EarlyDay__c = 'Tuesday'),
        AccessLevel.SYSTEM_MODE
      );
      Database.update(
        new Season__c(
          Id = GeneratedTestData.ids.get('Season'),
          NumberedDays__c = true
        ),
        AccessLevel.SYSTEM_MODE
      );
      DayWords.forgetSeasons();
      String season = seasonName();
      Map<String, Object> flagpoleIs = new Map<String, Object>{
        'season' => season,
        'kind' => 'fixed activity',
        'program' => 'Main',
        'name' => 'Flagpole'
      };
      Test.startTest();
      List<Object> read = AgentAskFirstTestCalls.ask(
        new AgentReadSetup(),
        'GET',
        flagpoleIs
      );
      Map<String, Object> change = flagpoleIs.clone();
      change.put('fields', new Map<String, Object>{ 'early_day' => 'Day 3' });
      change.put('seen', new Map<String, Object>{ 'early_day' => 'Day 2' });
      List<Object> changed = AgentAskFirstTestCalls.ask(
        new AgentChangeSetup(),
        'POST',
        change
      );
      Test.stopTest();

      Assert.isTrue(
        String.valueOf(read[1]).contains('early_day: Day 2'),
        String.valueOf(read[1])
      );
      Assert.areEqual(200, changed[0], String.valueOf(changed[1]));
      Assert.isTrue(
        String.valueOf(changed[1]).contains('early day Day 3'),
        String.valueOf(changed[1])
      );
      Assert.areEqual(
        'Wednesday',
        [SELECT EarlyDay__c FROM FixedActivity__c WHERE Id = :flagpole]
        .EarlyDay__c,
        'What is stored stays the weekday'
      );
    }
  }

  // API-1.142: a date that doesn't exist is refused through Change in setup, never moved to one that does.
  @IsTest
  static void aWeeksDateThatDoesNotExistIsRefused() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Id week = GeneratedTestData.ids.get('Week 1');
      Date first = [
        SELECT StartDate__c
        FROM Week__c
        WHERE Id = :week
        WITH SYSTEM_MODE
      ]
      .StartDate__c;
      Test.startTest();
      List<Object> refused = AgentAskFirstTestCalls.ask(
        new AgentChangeSetup(),
        'POST',
        new Map<String, Object>{
          'season' => seasonName(),
          'kind' => 'week',
          'name' => 'Week 1',
          'fields' => new Map<String, Object>{ 'start_date' => '2026-02-30' },
          'seen' => new Map<String, Object>{
            'start_date' => String.valueOf(first)
          }
        }
      );
      Test.stopTest();
      Assert.areEqual(400, refused[0], String.valueOf(refused[1]));
      Assert.isTrue(
        String.valueOf(refused[1]).contains('as a date like'),
        String.valueOf(refused[1])
      );
      Assert.areEqual(
        first,
        [SELECT StartDate__c FROM Week__c WHERE Id = :week WITH SYSTEM_MODE]
        .StartDate__c
      );
    }
  }

  @IsTest
  static void notesWithLineBreaksAndGroupsThatFitAsTheTableHasThem() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      String season = seasonName();
      Id pool = GeneratedTestData.ids.get('Pool');
      update as user new Location__c(
        Id = pool,
        Notes__c = 'Deep end\nShallow end'
      );
      Test.startTest();
      List<Object> read = AgentAskFirstTestCalls.ask(
        new AgentReadSetup(),
        'GET',
        new Map<String, Object>{
          'season' => season,
          'kind' => 'location',
          'name' => 'Pool'
        }
      );
      String notes = String.valueOf(read[1])
        .substringAfter('notes: ')
        .substringBefore('; runs_in: ');
      List<Object> changed = AgentAskFirstTestCalls.ask(
        new AgentChangeSetup(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'kind' => 'location',
          'name' => 'Pool',
          'fields' => new Map<String, Object>{ 'notes' => 'Deep end only' },
          'seen' => new Map<String, Object>{ 'notes' => notes }
        }
      );
      List<Object> none = AgentAskFirstTestCalls.ask(
        new AgentAddSetup(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'kind' => 'location',
          'name' => 'Lake',
          'fields' => new Map<String, Object>{ 'groups_that_fit' => '0' }
        }
      );
      Test.stopTest();
      Assert.areEqual('Deep end Shallow end', notes);
      Assert.areEqual(200, changed[0], String.valueOf(changed[1]));
      Assert.areEqual(
        'Deep end only',
        [SELECT Notes__c FROM Location__c WHERE Id = :pool WITH SYSTEM_MODE]
        .Notes__c
      );
      Assert.areEqual(400, none[0]);
      Assert.areEqual(
        'Give the groups that fit as a whole number, 1 or more.',
        none[1]
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Location__c WHERE Name = 'Lake' WITH SYSTEM_MODE]
      );
    }
  }

  // API-1.53
  @IsTest
  static void runsInIsTheTablesWeekTicksWithTheWeeksSeen() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      String season = seasonName();
      Id groupA = GeneratedTestData.ids.get('Group A');
      Test.startTest();
      List<Object> read = AgentAskFirstTestCalls.ask(
        new AgentReadSetup(),
        'GET',
        new Map<String, Object>{
          'season' => season,
          'kind' => 'group',
          'name' => 'Group A'
        }
      );
      // Week 3 back on, Week 2 off: as ticking and unticking on the table.
      List<Object> changed = AgentAskFirstTestCalls.ask(
        new AgentChangeSetup(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'kind' => 'group',
          'name' => 'Group A',
          'fields' => new Map<String, Object>{
            'runs_in' => new List<String>{
              'Week 1',
              'week 3',
              'Week 4',
              'Week 5',
              'Week 6'
            }
          },
          'seen' => new Map<String, Object>{
            'runs_in' => '["Week 2", "Week 1", "Week 4", "Week 5", "Week 6"]'
          }
        }
      );
      List<Object> stale = AgentAskFirstTestCalls.ask(
        new AgentChangeSetup(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'kind' => 'group',
          'name' => 'Group A',
          'fields' => new Map<String, Object>{
            'runs_in' => new List<String>()
          },
          'seen' => new Map<String, Object>{
            'runs_in' => new List<String>{ 'Week 1', 'Week 2' }
          }
        }
      );
      List<Object> unseen = AgentAskFirstTestCalls.ask(
        new AgentChangeSetup(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'kind' => 'group',
          'name' => 'Group A',
          'fields' => new Map<String, Object>{
            'runs_in' => new List<String>{ 'Week 1' }
          }
        }
      );
      List<Object> nowhere = AgentAskFirstTestCalls.ask(
        new AgentChangeSetup(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'kind' => 'group',
          'name' => 'Group A',
          'fields' => new Map<String, Object>{
            'runs_in' => new List<String>{ 'Week 9' }
          },
          'seen' => new Map<String, Object>{
            'runs_in' => new List<String>{ 'Week 1', 'Week 3' }
          }
        }
      );
      Test.stopTest();
      Assert.areEqual(200, read[0], String.valueOf(read[1]));
      Assert.isTrue(
        String.valueOf(read[1])
          .contains(
            'runs_in: [\"Week 1\",\"Week 2\",\"Week 4\",\"Week 5\",\"Week 6\"]. Send these back'
          ),
        String.valueOf(read[1])
      );
      Assert.areEqual(200, changed[0], String.valueOf(changed[1]));
      Assert.areEqual(
        'Changed the group "Group A": weeks Week 1, week 3, Week 4, Week 5, Week 6.',
        changed[1]
      );
      List<WeekException__c> marks = [
        SELECT Week__r.Name
        FROM WeekException__c
        WHERE Group__c = :groupA
        WITH SYSTEM_MODE
      ];
      Assert.areEqual(1, marks.size());
      Assert.areEqual('Week 2', marks[0].Week__r.Name);
      Assert.areEqual(409, stale[0], String.valueOf(stale[1]));
      Assert.areEqual(400, unseen[0]);
      Assert.isTrue(
        String.valueOf(unseen[1])
          .startsWith(
            'Say what each field held when you read it (seen: runs_in)'
          ),
        String.valueOf(unseen[1])
      );
      Assert.areEqual(400, nowhere[0]);
      Assert.isTrue(
        String.valueOf(nowhere[1])
          .startsWith('There is no week called "Week 9" in this season.'),
        String.valueOf(nowhere[1])
      );
      Assert.areEqual(
        1,
        [
          SELECT COUNT()
          FROM WeekException__c
          WHERE Group__c = :groupA
          WITH SYSTEM_MODE
        ],
        'Nothing saved when refused.'
      );
    }
  }

  // API-1.54, API-1.55
  @IsTest
  static void coversAndWhoTakeNamesWithCommas() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      String season = seasonName();
      Id rest = GeneratedTestData.ids.get('Rest');
      Id groupB = GeneratedTestData.ids.get('Group B');
      update as user new Group__c(Id = groupB, Name = 'Bunk 4, boys');
      Test.startTest();
      List<Object> read = AgentAskFirstTestCalls.ask(
        new AgentReadSetup(),
        'GET',
        new Map<String, Object>{
          'season' => season,
          'kind' => 'recurring activity',
          'name' => 'Rest'
        }
      );
      List<Object> covered = AgentAskFirstTestCalls.ask(
        new AgentChangeSetup(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'kind' => 'recurring activity',
          'name' => 'Rest',
          'fields' => new Map<String, Object>{
            'covers' => new List<String>{ 'Bunk 4, boys', 'Seniors' }
          },
          'seen' => new Map<String, Object>{
            'covers' => new List<String>{ 'Seniors' }
          }
        }
      );
      List<Object> who = AgentAskFirstTestCalls.ask(
        new AgentChangeActivityRules(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'name' => 'Swim',
          'fields' => new Map<String, Object>{
            'who_can_do_it' => new List<String>{ 'Bunk 4, boys' }
          },
          'seen' => new Map<String, Object>{
            'who_can_do_it' => new List<String>{ 'Group A' }
          }
        }
      );
      List<Object> whoRead = AgentAskFirstTestCalls.ask(
        new AgentReadActivityRules(),
        'GET',
        new Map<String, Object>{ 'season' => season, 'name' => 'Swim' }
      );
      // Seen with other capitals is not what it holds: refused.
      List<Object> casing = AgentAskFirstTestCalls.ask(
        new AgentChangeSetup(),
        'POST',
        new Map<String, Object>{
          'season' => season,
          'kind' => 'recurring activity',
          'name' => 'Rest',
          'fields' => new Map<String, Object>{ 'covers' => new List<String>() },
          'seen' => new Map<String, Object>{
            'covers' => new List<String>{ 'bunk 4, boys', 'Seniors' }
          }
        }
      );
      Test.stopTest();
      Assert.areEqual(200, read[0], String.valueOf(read[1]));
      Assert.isTrue(
        String.valueOf(read[1]).contains('covers: ["Seniors"]'),
        String.valueOf(read[1])
      );
      Assert.areEqual(200, covered[0], String.valueOf(covered[1]));
      Assert.areEqual(
        2,
        [
          SELECT COUNT()
          FROM Coverage__c
          WHERE RecurringActivity__c = :rest
          WITH SYSTEM_MODE
        ]
      );
      Assert.areEqual(
        1,
        [
          SELECT COUNT()
          FROM Coverage__c
          WHERE RecurringActivity__c = :rest AND Group__c = :groupB
          WITH SYSTEM_MODE
        ]
      );
      Assert.areEqual(200, who[0], String.valueOf(who[1]));
      Assert.isTrue(
        String.valueOf(whoRead[1]).contains('who_can_do_it: ["Bunk 4, boys"];'),
        String.valueOf(whoRead[1])
      );
      Assert.areEqual(409, casing[0], String.valueOf(casing[1]));
    }
  }

  // Design guide §2: something gone since it was found is refused by its name, never "That".
  @IsTest
  static void somethingGoneSinceItWasFoundIsNamed() {
    AgentSetupRecords.Found swim = new AgentSetupRecords.Found();
    swim.id = Id.valueOf(
      Activity__c.SObjectType.getDescribe(SObjectDescribeOptions.DEFERRED)
        .getKeyPrefix() + '000000000000'
    );
    swim.name = 'Swim';
    try {
      AgentActivityRules.lock(swim);
      Assert.fail('Nothing is held that is gone');
    } catch (SchedulingException e) {
      Assert.areEqual(
        '"Swim" is no longer there, or you can\'t see it.',
        e.getMessage()
      );
    }
  }
}
