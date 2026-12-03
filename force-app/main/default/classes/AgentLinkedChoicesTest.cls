/**
 * Linked choices through an AI (docs/protocol/api.md API-1.131 to API-1.134): the read, each change
 * through the editor's own save and the delete's question. Every test acts as a scheduler with only
 * the Shoresh Scheduler permission set. Names are made up.
 */
@IsTest
private class AgentLinkedChoicesTest {
  private static Id save(LinkedChoiceSaves.Edit edit) {
    return LinkedChoicesController.saveLinkedChoice(JSON.serialize(edit));
  }

  private static LinkedChoice__c saved(Id choiceId) {
    return [
      SELECT
        Name,
        AppliesTo__c,
        (SELECT Weekday__c, TimeBlock__c FROM Times__r ORDER BY Weekday__c),
        (SELECT Division__c FROM Coverages__r)
      FROM LinkedChoice__c
      WHERE Id = :choiceId
    ];
  }

  /** "Drama" through the AI's own make, on Monday's Period 1. */
  private static Id made(LinkedChoicesMenu menu) {
    List<Object> answer = LinkedChoicesMenu.sent(
      new AgentMakeLinkedChoice(),
      menu.at(
        new Map<String, Object>{
          'activity' => 'Drama',
          'name' => 'Drama',
          'times' => LinkedChoicesMenu.periods('monday', 'Period 1')
        }
      )
    );
    Assert.areEqual(200, answer[0], String.valueOf(answer[1]));
    return [SELECT Id FROM LinkedChoice__c WHERE Name = 'Drama' LIMIT 1].Id;
  }

  // CORE-6.26 (review of #648): who a linked choice applies to is changed only as the AI read
  // it; a colleague's change since is a conflict, nothing saved; and it must be said.
  @IsTest
  static void appliesToChangedSinceTheAiReadItIsAConflict() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      Id choiceId = made(menu);
      // A colleague makes it Only these after the AI read All.
      Database.update(
        new LinkedChoice__c(Id = choiceId, AppliesTo__c = 'OnlyThese'),
        AccessLevel.USER_MODE
      );
      Test.startTest();
      List<Object> stale = LinkedChoicesMenu.sent(
        new AgentChangeLinkedChoice(),
        menu.at(
          new Map<String, Object>{
            'name' => 'Drama',
            'applies_to' => 'All except',
            'seen' => new Map<String, Object>{ 'applies_to' => 'All' }
          }
        )
      );
      List<Object> unsaid = LinkedChoicesMenu.sent(
        new AgentChangeLinkedChoice(),
        menu.at(
          new Map<String, Object>{
            'name' => 'Drama',
            'applies_to' => 'All except'
          }
        )
      );
      List<Object> blank = LinkedChoicesMenu.sent(
        new AgentChangeLinkedChoice(),
        menu.at(
          new Map<String, Object>{
            'name' => 'Drama',
            'applies_to' => 'All except',
            'seen' => new Map<String, Object>{ 'applies_to' => '' }
          }
        )
      );
      Test.stopTest();
      Assert.areEqual(409, stale[0], String.valueOf(stale[1]));
      Assert.areEqual(
        'Changed by someone else since you opened it: "Drama" now applies to Only these. Read it again.',
        String.valueOf(stale[1])
      );
      for (List<Object> refused : new List<List<Object>>{ unsaid, blank }) {
        Assert.areEqual(400, refused[0], String.valueOf(refused[1]));
        Assert.isTrue(
          String.valueOf(refused[1])
            .startsWith('Say who it applied to when you read it'),
          String.valueOf(refused[1])
        );
      }
      Assert.areEqual(
        'OnlyThese',
        [
          SELECT AppliesTo__c
          FROM LinkedChoice__c
          WHERE Id = :choiceId
          WITH SYSTEM_MODE
        ]
        .AppliesTo__c
      );
    }
  }

  // API-1.131
  @IsTest
  static void anAgentReadsWhatTheEditorReads() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      Test.startTest();
      RestContext.request = new RestRequest();
      RestContext.request.httpMethod = 'GET';
      RestContext.request.params.put('elective_set', 'chugim');
      RestContext.request.params.put(
        'season',
        (String) menu.at(new Map<String, Object>()).get('season')
      );
      RestContext.response = new RestResponse();
      AgentLinkedChoices.get();
      Test.stopTest();
      String text = RestContext.response.responseBody.toString();
      Assert.areEqual(200, RestContext.response.statusCode, text);
      Map<String, Object> read = (Map<String, Object>) JSON.deserializeUntyped(
        text
      );
      Assert.areEqual(
        new Set<String>{
          'elective_set',
          'set_id',
          'setup',
          'labels',
          'places',
          'season'
        },
        read.keySet()
      );
      Assert.areEqual(menu.setId, read.get('set_id'));
      Assert.areEqual(
        3,
        ((List<Object>) ((Map<String, Object>) read.get('places')).get('cells'))
          .size()
      );
    }
  }

  // API-1.132
  @IsTest
  static void anAgentMakesOneThroughTheEditorsSave() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      Test.startTest();
      List<Object> answer = LinkedChoicesMenu.sent(
        new AgentMakeLinkedChoice(),
        menu.at(
          new Map<String, Object>{
            'activity' => 'drama',
            'name' => 'Drama double',
            'times' => LinkedChoicesMenu.periods('Monday', 'Period 1'),
            'applies_to' => 'only these',
            'divisions' => new List<Object>{ 'Juniors' }
          }
        )
      );
      Test.stopTest();
      Assert.areEqual(200, answer[0], String.valueOf(answer[1]));
      Assert.areEqual('Made the linked choice "Drama double".', answer[1]);
      LinkedChoice__c choice = saved(
        [SELECT Id FROM LinkedChoice__c WHERE Name = 'Drama double'].Id
      );
      Assert.areEqual('OnlyThese', choice.AppliesTo__c);
      Assert.areEqual(1, choice.Times__r.size());
      Assert.areEqual(
        menu.ids.get('Period 1'),
        choice.Times__r[0].TimeBlock__c
      );
      Assert.areEqual(
        menu.ids.get('Juniors'),
        choice.Coverages__r[0].Division__c
      );
    }
  }

  // API-1.132
  @IsTest
  static void anAgentIsRefusedWhatTheEditorDoesntOffer() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      Test.startTest();
      Map<String, Object> notThere = new Map<String, Object>{
        'activity' => 'Drama',
        'name' => 'Drama',
        'times' => LinkedChoicesMenu.periods('Friday', 'Period 1')
      };
      List<Object> answer = LinkedChoicesMenu.sent(
        new AgentMakeLinkedChoice(),
        menu.at(notThere)
      );
      Assert.areEqual(400, answer[0]);
      Assert.areEqual(
        'Chugim isn\'t at Friday Period 1 on any schedule. Nothing was changed.',
        answer[1]
      );
      Map<String, Object> none = new Map<String, Object>{
        'activity' => 'Drama',
        'name' => 'Drama'
      };
      Assert.areEqual(
        400,
        LinkedChoicesMenu.sent(new AgentMakeLinkedChoice(), menu.at(none))[0]
      );
      Map<String, Object> notOffered = new Map<String, Object>{
        'activity' => 'Archery',
        'name' => 'Archery',
        'times' => LinkedChoicesMenu.periods('Monday', 'Period 1')
      };
      answer = LinkedChoicesMenu.sent(
        new AgentMakeLinkedChoice(),
        menu.at(notOffered)
      );
      Assert.areEqual(400, answer[0]);
      Assert.isTrue(String.valueOf(answer[1]).contains('It offers: Drama'));
      // Divisions while it applies to All, one not there, nothing a name, and a name too long.
      for (
        Map<String, Object> more : new List<Map<String, Object>>{
          new Map<String, Object>{
            'divisions' => new List<Object>{ 'Juniors' }
          },
          new Map<String, Object>{
            'applies_to' => 'Only these',
            'divisions' => new List<Object>{ 'Nobody' }
          },
          new Map<String, Object>{
            'applies_to' => 'Only these',
            'divisions' => new List<Object>{ null }
          },
          new Map<String, Object>{ 'name' => 'x'.repeat(81) }
        }
      ) {
        Map<String, Object> refused = new Map<String, Object>{
          'activity' => 'Drama',
          'name' => 'Drama',
          'times' => LinkedChoicesMenu.periods('Monday', 'Period 1')
        };
        refused.putAll(more);
        answer = LinkedChoicesMenu.sent(
          new AgentMakeLinkedChoice(),
          menu.at(refused)
        );
        Assert.areEqual(400, answer[0], String.valueOf(answer[1]));
      }
      Test.stopTest();
      Assert.areEqual(0, [SELECT COUNT() FROM LinkedChoice__c]);
    }
  }

  // API-1.132, API-1.133: what an AI names that isn't there is refused, saying what is (the
  // elective set, the activity, the linked choice), and so is a kind of "applies to" the editor
  // doesn't have; nothing is made or changed.
  @IsTest
  static void whatIsntThereIsRefusedSayingWhatIs() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      made(menu);
      Map<String, Object> times = new Map<String, Object>{
        'times' => LinkedChoicesMenu.periods('Monday', 'Period 1')
      };
      Map<String, Object> noSuchSet = menu.at(
        new Map<String, Object>{ 'name' => 'Drama', 'elective_set' => 'Sports' }
      );
      Map<String, Object> noActivity = menu.at(
        new Map<String, Object>{ 'name' => 'Art', 'activity' => '' }
      );
      noActivity.putAll(times);
      Map<String, Object> oddKind = menu.at(
        new Map<String, Object>{
          'activity' => 'Drama',
          'name' => 'Drama 2',
          'applies_to' => 'sometimes'
        }
      );
      oddKind.putAll(times);
      Test.startTest();
      List<Object> wrongSet = LinkedChoicesMenu.sent(
        new AgentChangeLinkedChoice(),
        noSuchSet
      );
      List<Object> choice = LinkedChoicesMenu.sent(
        new AgentChangeLinkedChoice(),
        menu.at(new Map<String, Object>{ 'name' => 'Nope', 'new_name' => 'X' })
      );
      List<Object> unnamed = LinkedChoicesMenu.sent(
        new AgentChangeLinkedChoice(),
        menu.at(new Map<String, Object>{ 'new_name' => 'X' })
      );
      List<Object> otherActivity = LinkedChoicesMenu.sent(
        new AgentChangeLinkedChoice(),
        menu.at(
          new Map<String, Object>{
            'name' => 'Drama',
            'activity' => 'Archery',
            'new_name' => 'X'
          }
        )
      );
      List<Object> activity = LinkedChoicesMenu.sent(
        new AgentMakeLinkedChoice(),
        noActivity
      );
      List<Object> kind = LinkedChoicesMenu.sent(
        new AgentMakeLinkedChoice(),
        oddKind
      );
      Test.stopTest();
      Assert.areEqual(400, wrongSet[0], String.valueOf(wrongSet[1]));
      Assert.areEqual(
        'No elective set called "Sports". There are: Chugim.',
        wrongSet[1]
      );
      Assert.areEqual(400, choice[0], String.valueOf(choice[1]));
      Assert.areEqual(
        'Chugim has no linked choice called "Nope". It has: Drama.',
        choice[1]
      );
      Assert.areEqual(400, unnamed[0], String.valueOf(unnamed[1]));
      Assert.areEqual(
        'Say which linked choice (name). It has: Drama.',
        unnamed[1]
      );
      // Refused, but its sentence ("has no linked choice called "Drama". It has: Drama.") leaves
      // out that Drama isn't Archery's: listed in the PR, so its words are not pinned here.
      Assert.areEqual(400, otherActivity[0], String.valueOf(otherActivity[1]));
      Assert.areEqual(400, activity[0], String.valueOf(activity[1]));
      Assert.areEqual(
        'Say which activity (activity). It offers: Drama.',
        activity[1]
      );
      Assert.areEqual(400, kind[0], String.valueOf(kind[1]));
      Assert.areEqual(
        'It applies to All, Only these or All except (applies_to).',
        kind[1]
      );
      Assert.areEqual(
        1,
        [SELECT COUNT() FROM LinkedChoice__c WITH SYSTEM_MODE],
        'Only the one made'
      );
      Assert.areEqual(
        1,
        [
          SELECT COUNT()
          FROM LinkedChoice__c
          WHERE Name = 'Drama'
          WITH SYSTEM_MODE
        ]
      );
    }
  }

  // API-1.132
  @IsTest
  static void aSetOnNoScheduleHasNothingToMakeOneOn() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      Database.delete(
        [SELECT Id FROM Schedule__c WHERE Origin__c = 'Manual'],
        AccessLevel.SYSTEM_MODE
      );
      Test.startTest();
      List<Object> answer = LinkedChoicesMenu.sent(
        new AgentMakeLinkedChoice(),
        menu.at(
          new Map<String, Object>{
            'activity' => 'Drama',
            'name' => 'Drama',
            'times' => LinkedChoicesMenu.periods('Monday', 'Period 1')
          }
        )
      );
      Test.stopTest();
      Assert.areEqual(400, answer[0]);
      Assert.areEqual(
        'Chugim isn\'t on any schedule, so no linked choice can be made for it. Nothing was changed.',
        answer[1]
      );
    }
  }

  // API-1.133
  @IsTest
  static void anAgentChangesOneThroughTheEditorsSave() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      Id choiceId = made(menu);
      Test.startTest();
      List<Object> answer = LinkedChoicesMenu.sent(
        new AgentChangeLinkedChoice(),
        menu.at(
          new Map<String, Object>{
            'name' => 'drama',
            'new_name' => 'Drama double',
            'applies_to' => 'All except',
            // Who it applied to as the AI read it (CORE-6.26).
            'seen' => new Map<String, Object>{ 'applies_to' => 'All' },
            'times_on' => LinkedChoicesMenu.periods('Tuesday', 'Lunch'),
            'times_off' => LinkedChoicesMenu.periods('Monday', 'Period 1'),
            'divisions_on' => new List<Object>{ 'Juniors' }
          }
        )
      );
      Assert.areEqual(200, answer[0], String.valueOf(answer[1]));
      Assert.areEqual('Changed the linked choice "Drama double".', answer[1]);
      LinkedChoice__c choice = saved(choiceId);
      Assert.areEqual('Drama double', choice.Name);
      Assert.areEqual('AllExcept', choice.AppliesTo__c);
      Assert.areEqual(1, choice.Times__r.size());
      Assert.areEqual('Tuesday', choice.Times__r[0].Weekday__c);
      Assert.areEqual(1, choice.Coverages__r.size());
      // A later change of one that names a division the set also sits in.
      Assert.areEqual(
        200,
        LinkedChoicesMenu.sent(
          new AgentChangeLinkedChoice(),
          menu.at(
            new Map<String, Object>{
              'name' => 'Drama double',
              'new_name' => 'Drama twice',
              'divisions_off' => new List<Object>{ 'Juniors' }
            }
          )
        )[0]
      );
      Test.stopTest();
      Assert.areEqual(0, saved(choiceId).Coverages__r.size());
    }
  }

  // API-1.132
  @IsTest
  static void whatTwoProgramsShareIsAskedAboutNeverPicked() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      Program__c teen = new Program__c(
        Season__c = menu.ids.get('Season'),
        Name = 'Teen'
      );
      Database.insert(teen, AccessLevel.USER_MODE);
      Division__c juniors = new Division__c(
        Program__c = teen.Id,
        Name = 'Juniors'
      );
      TimeBlock__c period = [
        SELECT StartTime__c, EndTime__c
        FROM TimeBlock__c
        WHERE Id = :menu.ids.get('Period 1')
      ];
      TimeBlock__c block = new TimeBlock__c(
        Program__c = teen.Id,
        Name = 'Period 1',
        StartTime__c = period.StartTime__c,
        EndTime__c = period.EndTime__c
      );
      Database.insert(
        new List<SObject>{ juniors, block },
        AccessLevel.USER_MODE
      );
      Test.startTest();
      AgentLinkedChoiceRefs refs = new AgentLinkedChoiceRefs(
        menu.at(new Map<String, Object>())
      );

      AgentLinkedDivisions divisions = new AgentLinkedDivisions(refs);
      List<Division__c> both = [
        SELECT Id, Name, Program__r.Name
        FROM Division__c
        WHERE Name = 'Juniors'
      ];
      Assert.areEqual(2, both.size());
      List<Division__c> reversed = new List<Division__c>{ both[1], both[0] };
      for (
        List<Division__c> offered : new List<List<Division__c>>{
          both,
          reversed
        }
      ) {
        try {
          divisions.idsOf(new List<Object>{ 'Juniors' }, offered);
          Assert.fail('A division two programs share was picked');
        } catch (ShoreshException e) {
          // The same words whichever order they come in.
          Assert.isTrue(
            e.getMessage().contains(' and Teen both have'),
            e.getMessage()
          );
        }
      }
      Assert.areEqual(
        juniors.Id,
        divisions.idsOf(
          new List<Object>{
            new Map<String, Object>{ 'name' => 'Juniors', 'program' => 'Teen' }
          },
          both
        )[0]
      );

      Set<String> offered = new Set<String>{
        'Monday|' + block.Id,
        'Monday|' + menu.ids.get('Period 1')
      };
      AgentLinkedPeriods periods = new AgentLinkedPeriods(refs);
      List<Object> asked = LinkedChoicesMenu.periods('Monday', 'Period 1');
      try {
        periods.of(asked, offered);
        Assert.fail('A time block two programs share was picked');
      } catch (ShoreshException e) {
        // In a fixed order, so the same ask gets the same words.
        Assert.isTrue(
          e.getMessage().startsWith('Main and Teen both have'),
          e.getMessage()
        );
      }
      // Its own period settles it, when unticking.
      periods.held = new Set<String>{ 'Monday|' + block.Id };
      Assert.areEqual(block.Id, periods.of(asked, offered)[0].blockId);
      Test.stopTest();
    }
  }

  // API-1.133: asked through the tool itself; what it holds settles it, so nothing is asked.
  @IsTest
  static void unTickingAPeriodItHoldsAsksNothingWhenTwoProgramsShareTheName() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      Program__c teen = new Program__c(
        Season__c = menu.ids.get('Season'),
        Name = 'Teen'
      );
      Database.insert(teen, AccessLevel.USER_MODE);
      TimeBlock__c period = [
        SELECT StartTime__c, EndTime__c
        FROM TimeBlock__c
        WHERE Id = :menu.ids.get('Period 1')
      ];
      TimeBlock__c block = new TimeBlock__c(
        Program__c = teen.Id,
        Name = 'Period 1',
        StartTime__c = period.StartTime__c,
        EndTime__c = period.EndTime__c
      );
      Database.insert(block, AccessLevel.USER_MODE);
      LinkedChoiceSaves.Edit first = new LinkedChoiceSaves.Edit();
      first.offeringId = menu.dramaId;
      first.name = 'Drama';
      first.periodsOn.add(menu.period('Tuesday', 'Period 1'));
      Id choiceId = save(first);
      // Teen's Monday Period 1, held although Chugim isn't placed there (as after an import or a
      // schedule changed since): the editor's save offers only where the set sits (ELECT-4.12).
      Database.insert(
        new LinkedChoiceTime__c(
          LinkedChoice__c = choiceId,
          Weekday__c = 'Monday',
          TimeBlock__c = block.Id
        ),
        AccessLevel.USER_MODE
      );
      Test.startTest();
      // Main's Period 1 sits on Monday too, so the name alone is two places.
      List<Object> answer = LinkedChoicesMenu.sent(
        new AgentChangeLinkedChoice(),
        menu.at(
          new Map<String, Object>{
            'name' => 'Drama',
            'times_off' => LinkedChoicesMenu.periods('Monday', 'Period 1')
          }
        )
      );
      Test.stopTest();
      Assert.areEqual(200, answer[0], String.valueOf(answer[1]));
      List<LinkedChoiceTime__c> left = saved(choiceId).Times__r;
      Assert.areEqual(1, left.size());
      Assert.areEqual('Tuesday', left[0].Weekday__c);
    }
  }

  // API-1.133: asked through the tool itself, as for a period.
  @IsTest
  static void unTickingADivisionItNamesAsksNothingWhenTwoProgramsShareTheName() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      Id choiceId = made(menu);
      Program__c teen = new Program__c(
        Season__c = menu.ids.get('Season'),
        Name = 'Teen'
      );
      Database.insert(teen, AccessLevel.USER_MODE);
      Division__c juniors = new Division__c(
        Program__c = teen.Id,
        Name = 'Juniors'
      );
      Database.insert(juniors, AccessLevel.USER_MODE);
      LinkedChoiceSaves.Edit named = new LinkedChoiceSaves.Edit();
      named.id = choiceId;
      named.appliesTo = 'OnlyThese';
      // What the editor showed before (CORE-6.26).
      named.seenAppliesTo = 'All';
      named.divisionsOn.add(menu.ids.get('Juniors'));
      save(named);
      Test.startTest();
      List<Object> answer = LinkedChoicesMenu.sent(
        new AgentChangeLinkedChoice(),
        menu.at(
          new Map<String, Object>{
            'name' => 'Drama',
            'divisions_off' => new List<Object>{ 'Juniors' }
          }
        )
      );
      Test.stopTest();
      Assert.areEqual(200, answer[0], String.valueOf(answer[1]));
      Assert.areEqual(0, saved(choiceId).Coverages__r.size());
    }
  }

  // API-1.133
  @IsTest
  static void anAgentsTickTwiceIsOneTick() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      Id choiceId = made(menu);
      Test.startTest();
      for (Integer i = 0; i < 2; i++) {
        Assert.areEqual(
          200,
          LinkedChoicesMenu.sent(
            new AgentChangeLinkedChoice(),
            menu.at(
              new Map<String, Object>{
                'name' => 'Drama',
                'times_on' => LinkedChoicesMenu.periods('Tuesday', 'Period 1')
              }
            )
          )[0]
        );
      }
      // Unticking what is already off is the same as once.
      for (Integer i = 0; i < 2; i++) {
        Assert.areEqual(
          200,
          LinkedChoicesMenu.sent(
            new AgentChangeLinkedChoice(),
            menu.at(
              new Map<String, Object>{
                'name' => 'Drama',
                'times_off' => LinkedChoicesMenu.periods('Tuesday', 'Lunch')
              }
            )
          )[0]
        );
      }
      Test.stopTest();
      Assert.areEqual(2, saved(choiceId).Times__r.size());
    }
  }

  // API-1.133
  @IsTest
  static void aNameTwoShareIsAskedAboutAndDivisionsNeedOnlyThese() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      made(menu);
      Test.startTest();
      // The editor shows no divisions to tick while it applies to All; a blank name is its words.
      List<Object> answer = LinkedChoicesMenu.sent(
        new AgentChangeLinkedChoice(),
        menu.at(
          new Map<String, Object>{
            'name' => 'Drama',
            'divisions_on' => new List<Object>{ 'Juniors' }
          }
        )
      );
      Assert.areEqual(400, answer[0]);
      Assert.isTrue(String.valueOf(answer[1]).contains('applies to All'));
      answer = LinkedChoicesMenu.sent(
        new AgentChangeLinkedChoice(),
        menu.at(new Map<String, Object>{ 'name' => 'Drama', 'new_name' => ' ' })
      );
      Assert.areEqual(400, answer[0]);
      Assert.isTrue(
        String.valueOf(answer[1]).startsWith('Give the linked choice a name')
      );
      // A second of one name is saved, as the editor saves it; then which one is asked.
      Assert.areEqual(
        200,
        LinkedChoicesMenu.sent(
          new AgentMakeLinkedChoice(),
          menu.at(
            new Map<String, Object>{
              'activity' => 'Drama',
              'name' => 'Drama',
              'times' => LinkedChoicesMenu.periods('Tuesday', 'Period 1')
            }
          )
        )[0]
      );
      answer = LinkedChoicesMenu.sent(
        new AgentDeleteLinkedChoice(),
        menu.at(new Map<String, Object>{ 'name' => 'Drama' })
      );
      Test.stopTest();
      Assert.areEqual(400, answer[0]);
      Assert.isTrue(String.valueOf(answer[1]).contains('can\'t tell which'));
      Assert.areEqual(2, [SELECT COUNT() FROM LinkedChoice__c]);
    }
  }

  // API-1.134
  @IsTest
  static void anAgentsDeleteAsksTheScreensQuestionAndTakesItsRows() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      Id choiceId = made(menu);
      Map<String, Object> asked = menu.at(
        new Map<String, Object>{ 'name' => 'Drama' }
      );
      Test.startTest();
      // The helper refuses a delete that doesn't ask; what it asks is the screen's own.
      Assert.areEqual(
        'Delete "Drama"? A sheet that names it then counts as Drama.',
        SetupDelete.preview(choiceId).message
      );
      Assert.areEqual(
        'Delete "Drama"? A sheet that names it then counts as Drama.',
        new AgentDeleteLinkedChoice().preview(asked)
      );
      List<Object> answer = LinkedChoicesMenu.sent(
        new AgentDeleteLinkedChoice(),
        asked
      );
      Test.stopTest();
      Assert.areEqual(200, answer[0], String.valueOf(answer[1]));
      Assert.areEqual('Deleted "Drama".', answer[1]);
      Assert.areEqual(0, [SELECT COUNT() FROM LinkedChoice__c]);
      Assert.areEqual(0, [SELECT COUNT() FROM LinkedChoiceTime__c]);
    }
  }

  // API-1.105, API-1.133: a linked choice named under an activity it isn't linked to is refused
  // saying which it is linked to (once, with the names as saved), never as though it were
  // missing; nothing is changed.
  @IsTest
  static void aChoiceNamedUnderAnotherActivitySaysWhichItIsLinkedTo() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      Id choiceId = made(menu);
      // A second "Drama" of Drama, as the editor allows: Drama is still said once.
      Database.insert(
        new LinkedChoice__c(
          ElectiveSet__c = menu.setId,
          Offering__c = menu.dramaId,
          Name = 'Drama',
          AppliesTo__c = 'All',
          SortOrder__c = 2
        ),
        AccessLevel.USER_MODE
      );
      Test.startTest();
      List<Object> answer = LinkedChoicesMenu.sent(
        new AgentChangeLinkedChoice(),
        menu.at(
          new Map<String, Object>{
            'name' => 'drama',
            'activity' => 'archery',
            'new_name' => 'Drama double'
          }
        )
      );
      Test.stopTest();
      Assert.areEqual(400, answer[0], String.valueOf(answer[1]));
      Assert.areEqual(
        '"Drama" is linked to Drama, not "archery". Nothing was changed.',
        answer[1]
      );
      Assert.areEqual('Drama', saved(choiceId).Name);
    }
  }

  // API-1.25, API-1.132: the elective set is found as every name is found (FoundByName): spelled
  // exactly so wins over a look-alike earlier by name, never the first that reads the same; with
  // none spelled so, two look-alikes are asked about naming both, nothing changed.
  @IsTest
  static void aLookAlikeSetIsNeverTakenForTheOneNamed() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      Database.insert(
        new ElectiveSet__c(
          Season__c = menu.ids.get('Season'),
          Name = 'Chug-im'
        ),
        AccessLevel.USER_MODE
      );
      Test.startTest();
      List<Object> exact = LinkedChoicesMenu.sent(
        new AgentMakeLinkedChoice(),
        menu.at(
          new Map<String, Object>{
            'activity' => 'Drama',
            'name' => 'Drama',
            'times' => LinkedChoicesMenu.periods('Monday', 'Period 1')
          }
        )
      );
      List<Object> neither = LinkedChoicesMenu.sent(
        new AgentMakeLinkedChoice(),
        menu.at(
          new Map<String, Object>{
            'elective_set' => 'CHUG-IM',
            'activity' => 'Drama',
            'name' => 'Drama 2',
            'times' => LinkedChoicesMenu.periods('Monday', 'Period 1')
          }
        )
      );
      Test.stopTest();
      Assert.areEqual(200, exact[0], String.valueOf(exact[1]));
      Assert.areEqual(
        menu.setId,
        [SELECT ElectiveSet__c FROM LinkedChoice__c WHERE Name = 'Drama']
        .ElectiveSet__c
      );
      Assert.areEqual(400, neither[0], String.valueOf(neither[1]));
      String both = ' are both elective sets with that name, so Shoresh can\'t tell which you mean. Nothing was changed.';
      Assert.isTrue(
        neither[1] == '"Chug-im" and "Chugim"' + both ||
          neither[1] == '"Chugim" and "Chug-im"' + both,
        String.valueOf(neither[1])
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM LinkedChoice__c WHERE Name = 'Drama 2']
      );
    }
  }
}
