/**
 * Shoresh's terms, accepted once per camp by a Salesforce admin, before anything runs
 * (docs/protocol/core.md CORE-6.34 to CORE-6.37; API-1.184, API-4.13). Each test switches the gate
 * on (every other Apex test runs as a camp that has accepted) and goes in through the real doors: a
 * screen's Apex action, an AI's web address, a key's web address and a Flow action.
 * Synthetic data only.
 */
@IsTest
private class TermsGateTest {
  /** The permission set an admin profile owns (Profile carries no permissions in a query). */
  private static PermissionSet adminProfileSet() {
    return [
      SELECT Id, ProfileId
      FROM PermissionSet
      WHERE
        IsOwnedByProfile = TRUE
        AND PermissionsInstallPackaging = TRUE
        AND Profile.UserType = 'Standard'
        AND Profile.UserLicense.Name = 'Salesforce'
      ORDER BY Profile.Name
      LIMIT 1
    ];
  }

  /** A Salesforce admin: someone whose profile may install apps. */
  private static User admin() {
    PermissionSet installs = adminProfileSet();
    String unique = String.valueOf(Crypto.getRandomInteger()).replace('-', '');
    User user = new User(
      Alias = 'admin',
      Email = 'admin' + unique + '@example.com',
      Username = 'admin' + unique + '@example.com.scheduling',
      FirstName = 'Dana',
      LastName = 'Admin',
      ProfileId = installs.ProfileId,
      TimeZoneSidKey = 'America/New_York',
      LocaleSidKey = 'en_US',
      EmailEncodingKey = 'UTF-8',
      LanguageLocaleKey = 'en_US'
    );
    System.runAs(new User(Id = UserInfo.getUserId())) {
      insert user;
    }
    return user;
  }

  private static void kept(String version) {
    insert new TermsAccepted__c(
      SetupOwnerId = UserInfo.getOrganizationId(),
      Version__c = version,
      AcceptedBy__c = UserInfo.getUserId(),
      AcceptedAt__c = Datetime.now()
    );
  }

  private static String refusalOf(Exception e) {
    return e.getMessage();
  }

  // CORE-6.34, CORE-6.36
  @IsTest
  static void beforeAcceptanceEveryScreenActionIsRefusedAndNoOneElseMayAccept() {
    TermsGate.enforced = true;
    System.runAs(TestData.scheduler()) {
      TermsGate.Terms shown = TermsGate.state();
      Assert.isFalse(shown.accepted);
      Assert.isFalse(shown.mayAccept, 'a scheduler only waits');
      Assert.areEqual(TermsGate.VERSION, shown.version);
      Assert.isNull(shown.acceptedVersion);
      try {
        SeasonSetupController.getCamps();
        Assert.fail('a screen action ran before the terms were accepted');
      } catch (AuraHandledException e) {
        Assert.areEqual(TermsGate.REFUSAL, refusalOf(e));
      }
      try {
        TermsGate.accept(TermsGate.VERSION);
        Assert.fail('someone who is not an admin accepted');
      } catch (AuraHandledException e) {
        Assert.areEqual(
          'Only a Salesforce admin can accept Shoresh\'s terms.',
          refusalOf(e)
        );
      }
    }
    Assert.isNull(
      TermsAccepted__c.getOrgDefaults()?.Version__c,
      'nothing kept'
    );
  }

  // CORE-6.34, CORE-6.35
  @IsTest
  static void anAdminAcceptsOnceForTheWholeCamp() {
    TermsGate.enforced = true;
    User dana = admin();
    System.runAs(dana) {
      TermsGate.Terms shown = TermsGate.state();
      Assert.isTrue(shown.mayAccept, 'an admin is asked');
      Assert.areEqual(UserInfo.getOrganizationName(), shown.camp);
      Test.startTest();
      TermsGate.Terms after = TermsGate.accept(TermsGate.VERSION);
      Test.stopTest();
      Assert.isTrue(after.accepted);
      Assert.areEqual(TermsGate.VERSION, after.acceptedVersion);
      Assert.areEqual('Dana Admin', after.acceptedBy);
      Assert.areEqual(Datetime.now().format('MMMM d, yyyy'), after.acceptedOn);
    }
    TermsAccepted__c record = TermsAccepted__c.getOrgDefaults();
    Assert.areEqual(TermsGate.VERSION, record.Version__c);
    Assert.areEqual(String.valueOf(dana.Id), record.AcceptedBy__c);
    // Everyone in the camp goes ahead now, with no acceptance of their own.
    System.runAs(TestData.scheduler()) {
      Assert.isTrue(TermsGate.state().accepted);
      Assert.isNotNull(SeasonSetupController.getCamps());
    }
  }

  /**
   * A permission set that lets its holder install apps, session-based if asked: a copy of an admin
   * profile's own permissions, so it carries whatever "Download AppExchange Packages" depends on in
   * this org's edition, with nothing named here.
   */
  private static PermissionSet installing(Boolean sessionBased) {
    List<String> names = new List<String>();
    for (
      Schema.SObjectField field : Schema.SObjectType.PermissionSet.fields.getMap()
        .values()
    ) {
      Schema.DescribeFieldResult about = field.getDescribe();
      if (
        about.getName().startsWith('Permissions') &&
        about.getType() == Schema.DisplayType.BOOLEAN &&
        about.isCreateable()
      ) {
        names.add(about.getName());
      }
    }
    Id profileSet = adminProfileSet().Id;
    SObject admins = Database.queryWithBinds(
      'SELECT ' +
        String.join(names, ', ') +
        ' FROM PermissionSet WHERE Id = :profileSet',
      new Map<String, Object>{ 'profileSet' => profileSet },
      AccessLevel.SYSTEM_MODE
    )[0];
    String unique = String.valueOf(Crypto.getRandomInteger()).replace('-', '');
    PermissionSet installs = new PermissionSet(
      Name = 'Installs' + unique,
      Label = 'Installs ' + unique,
      HasActivationRequired = sessionBased
    );
    for (String name : names) {
      if (admins.get(name) == true) {
        installs.put(name, true);
      }
    }
    Assert.isTrue(
      installs.PermissionsInstallPackaging,
      'the copy may install apps'
    );
    insert installs;
    return installs;
  }

  // CORE-6.34
  @IsTest
  static void anAdminThroughAPermissionSetIsAskedButNotThroughOneInactive() {
    TermsGate.enforced = true;
    User granted = TestData.scheduler();
    User notYet = TestData.scheduler();
    System.runAs(new User(Id = UserInfo.getUserId())) {
      insert new List<PermissionSetAssignment>{
        new PermissionSetAssignment(
          AssigneeId = granted.Id,
          PermissionSetId = installing(false).Id
        ),
        // Session-based: it counts only once activated in a session, which a test can't be.
        new PermissionSetAssignment(
          AssigneeId = notYet.Id,
          PermissionSetId = installing(true).Id
        )
      };
    }
    System.runAs(granted) {
      Assert.isTrue(
        TermsGate.state().mayAccept,
        'a permission set may make an admin'
      );
    }
    System.runAs(notYet) {
      Assert.isFalse(
        TermsGate.state().mayAccept,
        'an inactive set grants nothing'
      );
      try {
        TermsGate.accept(TermsGate.VERSION);
        Assert.fail('an inactive set let someone accept');
      } catch (AuraHandledException e) {
        Assert.areEqual(
          'Only a Salesforce admin can accept Shoresh\'s terms.',
          refusalOf(e)
        );
      }
    }
  }

  // CORE-6.35
  @IsTest
  static void anotherVersionThanTheOneReadIsRefusedAndAcceptedStaysAsFirstAccepted() {
    TermsGate.enforced = true;
    System.runAs(admin()) {
      try {
        TermsGate.accept('2000-01-01');
        Assert.fail('a version the person did not read was accepted');
      } catch (AuraHandledException e) {
        Assert.isTrue(
          refusalOf(e)
            .startsWith('Shoresh\'s terms changed since this page opened.'),
          refusalOf(e)
        );
      }
      Assert.isNull(TermsAccepted__c.getOrgDefaults()?.Version__c);
      TermsGate.accept(TermsGate.VERSION);
    }
    String first = TermsAccepted__c.getOrgDefaults().AcceptedBy__c;
    System.runAs(admin()) {
      TermsGate.accept(TermsGate.VERSION);
    }
    Assert.areEqual(first, TermsAccepted__c.getOrgDefaults().AcceptedBy__c);
  }

  // CORE-6.37
  @IsTest
  static void aNewVersionAsksAgainAndShowsTheOneAcceptedBefore() {
    TermsGate.enforced = true;
    kept('2026-01-01');
    System.runAs(TestData.scheduler()) {
      TermsGate.Terms shown = TermsGate.state();
      Assert.isFalse(shown.accepted);
      Assert.areEqual('2026-01-01', shown.acceptedVersion);
      try {
        SeasonSetupController.getCamps();
        Assert.fail('a screen action ran on an older acceptance');
      } catch (AuraHandledException e) {
        Assert.areEqual(TermsGate.REFUSAL, refusalOf(e));
      }
    }
    System.runAs(admin()) {
      Assert.isTrue(TermsGate.state().mayAccept);
      Assert.areEqual(
        TermsGate.VERSION,
        TermsGate.accept(TermsGate.VERSION).acceptedVersion
      );
    }
  }

  // API-1.184
  @IsTest
  static void anAiIsRefusedInPlainWordsBeforeAcceptance() {
    TermsGate.enforced = true;
    System.runAs(TestData.scheduler()) {
      Test.startTest();
      // A web address's request, as Salesforce answers one (a test can't be one).
      ScreenErrors.overWeb = true;
      RestContext.request = new RestRequest();
      RestContext.request.httpMethod = 'GET';
      RestContext.response = new RestResponse();
      AgentSeasons.get();
      Map<String, Object> read = (Map<String, Object>) JSON.deserializeUntyped(
        RestContext.response.responseBody.toString()
      );
      Assert.areEqual(400, RestContext.response.statusCode);
      Assert.areEqual(TermsGate.REFUSAL, read.get('message'));

      RestContext.request = new RestRequest();
      RestContext.request.httpMethod = 'POST';
      RestContext.request.requestBody = Blob.valueOf(
        JSON.serialize(new Map<String, Object>{ 'season' => 'Summer 2027' })
      );
      RestContext.response = new RestResponse();
      AgentClearElectives.post();
      Test.stopTest();
      Map<String, Object> change = (Map<String, Object>) JSON.deserializeUntyped(
        RestContext.response.responseBody.toString()
      );
      Assert.areEqual(400, RestContext.response.statusCode);
      Assert.areEqual(TermsGate.REFUSAL, change.get('message'));
      Assert.isFalse(change.containsKey('confirm'), 'nothing asked');
    }
  }

  // API-4.13
  @IsTest
  static void keysAndFlowsAreRefusedBeforeAcceptance() {
    TermsGate.enforced = true;
    System.runAs(TestData.scheduler()) {
      IncomingDivision.Record juniors = new IncomingDivision.Record();
      juniors.season = 'Summer 2027';
      juniors.source_system = 'Registration';
      juniors.division_name = 'Juniors';
      Test.startTest();
      List<IncomingResult> byFlow = IncomingDivision.division(
        new List<IncomingDivision.Record>{ juniors }
      );
      Assert.areEqual(IncomingBatch.PROBLEM, byFlow[0].result);
      Assert.areEqual(TermsGate.REFUSAL, byFlow[0].message);

      // A web address's request, as Salesforce answers one (a test can't be one).
      ScreenErrors.overWeb = true;
      RestContext.request = new RestRequest();
      RestContext.request.httpMethod = 'POST';
      RestContext.request.requestBody = Blob.valueOf(
        JSON.serialize(
          new Map<String, Object>{
            'records' => new List<Object>{
              new Map<String, Object>{
                'season' => 'Summer 2027',
                'source_system' => 'Registration',
                'division_name' => 'Juniors'
              }
            }
          }
        )
      );
      RestContext.response = new RestResponse();
      IncomingDivision.post();
      Assert.areEqual(400, RestContext.response.statusCode);
      Assert.isTrue(
        RestContext.response.responseBody.toString()
          .contains(JSON.serialize(TermsGate.REFUSAL)),
        RestContext.response.responseBody.toString()
      );

      OutgoingGroupSchedule.Request send = new OutgoingGroupSchedule.Request();
      send.to_system = 'Registration';
      send.season = 'Summer 2027';
      send.week = 'Week 1';
      List<OutgoingResult> sent = OutgoingGroupSchedule.send(
        new List<OutgoingGroupSchedule.Request>{ send }
      );
      Assert.isFalse(sent[0].sent);
      Assert.isTrue(
        sent[0].message.endsWith(': ' + TermsGate.REFUSAL),
        sent[0].message
      );

      RestContext.request = new RestRequest();
      RestContext.request.httpMethod = 'GET';
      RestContext.request.params.put('season', 'Summer 2027');
      RestContext.request.params.put('week', 'Week 1');
      RestContext.response = new RestResponse();
      OutgoingGroupSchedule.get();
      Test.stopTest();
      Assert.areEqual(400, RestContext.response.statusCode);
      Assert.isTrue(
        RestContext.response.responseBody.toString()
          .contains(JSON.serialize(TermsGate.REFUSAL)),
        RestContext.response.responseBody.toString()
      );
    }
    Assert.areEqual(0, [SELECT COUNT() FROM Division__c WITH SYSTEM_MODE]);
    Assert.areEqual(0, [SELECT COUNT() FROM Delivery__c WITH SYSTEM_MODE]);
  }
}
