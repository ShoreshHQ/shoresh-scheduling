/**
 * Shoresh's terms, accepted once per camp (docs/protocol/core.md CORE-6.34 to CORE-6.38;
 * docs/protocol/api/connector.md API-1.184; docs/protocol/api/outside-systems.md API-4.13).
 *
 * Until a Salesforce admin has accepted this Shoresh's version of the Terms of Use and the AI Use
 * Policy, nothing in Shoresh runs for anyone: every screen's Apex action (require(), first in each
 * @AuraEnabled method; `npm run check:terms-gate`), every AI and command-line request
 * (AgentRequest) and every key's or Flow's batch or send (IncomingBatch, OutgoingDoors) is refused
 * in the same words. The screens show the terms to an admin and a waiting line to everyone else
 * (c/app, c/termsGate). The acceptance is kept in the organization's own record of
 * TermsAccepted__c, a protected custom setting only this class writes, after it checked the person
 * may accept. A new VERSION asks again.
 */
public with sharing class TermsGate {
  /**
   * The version of the Terms of Use and AI Use Policy this Shoresh holds: the same as c/termsText's
   * TERMS_VERSION, and a new one whenever their words change (termsText.test.js).
   */
  public static final String VERSION = '2026-12-13-fcdf3f9f';

  /** What everyone hears before the terms are accepted: a screen, an AI, a key or a Flow. */
  public static final String REFUSAL = 'Shoresh can\'t be used until a Salesforce admin accepts its terms in the Shoresh Scheduling tab.';

  private static final String NOT_ADMIN = 'Only a Salesforce admin can accept Shoresh\'s terms.';
  private static final String CHANGED = 'Shoresh\'s terms changed since this page opened.';

  // Every other Apex test runs as a camp that has accepted; the gate's own tests switch it on
  // (TermsGateTest). Outside tests it is always on.
  @TestVisible
  private static Boolean enforced = !Test.isRunningTest();

  /** What the Shoresh tab and Settings' Legal show. */
  public class Terms {
    /** The version this Shoresh asks for. */
    @AuraEnabled
    public String version;
    /** Whether the camp accepted that version. */
    @AuraEnabled
    public Boolean accepted;
    /** Whether this person may accept it (read only while it isn't accepted). */
    @AuraEnabled
    public Boolean mayAccept;
    /** The organization's name, for "accept these terms for ...". */
    @AuraEnabled
    public String camp;
    /** The version last accepted, by whom and on what day; blank when none was. */
    @AuraEnabled
    public String acceptedVersion;
    @AuraEnabled
    public String acceptedBy;
    @AuraEnabled
    public String acceptedOn;
  }

  /** Refuses, in REFUSAL's words, while this version of the terms isn't accepted (CORE-6.36). */
  public static void require() {
    if (enforced && !accepted()) {
      throw ScreenErrors.of(REFUSAL);
    }
  }

  /** Whether the camp accepted this Shoresh's version of the terms. */
  public static Boolean accepted() {
    return TermsAccepted__c.getOrgDefaults()?.Version__c == VERSION;
  }

  /**
   * Whether this person may accept the terms for the camp: a Salesforce admin, someone whose
   * Salesforce lets them install and uninstall apps ("Download AppExchange Packages"), the same
   * person who accepts the terms when installing Shoresh (CORE-6.34). Read in system mode: the
   * person's own permissions, used only to refuse or to show the Accept button, never to grant.
   */
  public static Boolean mayAccept() {
    // Salesforce's own sum of this person's permissions now: profile, permission sets and groups,
    // a session-based set only while it is active.
    List<UserPermissionAccess> mine = [
      SELECT PermissionsInstallPackaging
      FROM UserPermissionAccess
      WITH SYSTEM_MODE
      LIMIT 1
    ];
    return !mine.isEmpty() && mine[0].PermissionsInstallPackaging == true;
  }

  /** The terms as the Shoresh tab and Settings show them (CORE-6.34, CORE-6.38). */
  @AuraEnabled
  public static Terms state() {
    try {
      return read();
    } catch (Exception e) {
      throw ScreenErrors.ofLoading(e);
    }
  }

  /**
   * Accept, from the Shoresh tab: this version, for the whole camp, by a Salesforce admin
   * (CORE-6.35). The version is the one the person read; another is refused and nothing is kept.
   * Accepted already, it stays as first accepted. No web address reaches this: an AI never accepts
   * for a person (API-1.184).
   */
  @AuraEnabled
  public static Terms accept(String versionRead) {
    if (!mayAccept()) {
      throw ScreenErrors.of(NOT_ADMIN);
    }
    if (versionRead != VERSION) {
      throw ScreenErrors.of(AgentRefusal.reload(CHANGED));
    }
    try {
      if (!accepted()) {
        TermsAccepted__c kept = TermsAccepted__c.getOrgDefaults();
        if (kept?.Id == null) {
          kept = new TermsAccepted__c(
            SetupOwnerId = UserInfo.getOrganizationId()
          );
        }
        kept.Version__c = VERSION;
        kept.AcceptedBy__c = UserInfo.getUserId();
        kept.AcceptedAt__c = Datetime.now();
        // System mode: the protected setting is Shoresh's own record, which no person may write;
        // it is written only here, after mayAccept() above (security-review register).
        Database.upsert(kept, AccessLevel.SYSTEM_MODE);
      }
      return read();
    } catch (Exception e) {
      throw ScreenErrors.of(e);
    }
  }

  private static Terms read() {
    Terms answer = new Terms();
    answer.version = VERSION;
    answer.camp = UserInfo.getOrganizationName();
    TermsAccepted__c kept = TermsAccepted__c.getOrgDefaults();
    answer.accepted = kept?.Version__c == VERSION;
    answer.mayAccept = answer.accepted ? false : mayAccept();
    if (String.isNotBlank(kept?.Version__c)) {
      answer.acceptedVersion = kept.Version__c;
      answer.acceptedOn = kept.AcceptedAt__c?.format('MMMM d, yyyy');
      for (User who : [
        SELECT Name
        FROM User
        WHERE Id = :kept.AcceptedBy__c
        WITH USER_MODE
        LIMIT 1
      ]) {
        answer.acceptedBy = who.Name;
      }
    }
    return answer;
  }
}
