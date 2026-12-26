/**
 * What an AI sends to assign_elective_seats (AgentAssignElectiveSeats), read in one typed pass
 * (CORE-6.22): an untyped read of a large camp's 12,000 seats alone takes Salesforce seconds, a
 * typed one a tenth of that (measured in shoresh-test, 2026-11-29: 2,151 ms against 347 ms). Read
 * strictly, so a body with anything else in it (a field Shoresh doesn't know, a value of another
 * kind) is left to the usual read, and refused in the same words. In the fields, the seats are
 * their digest (AgentRequestInOrder), so the ask-first ticket binds every seat as read.
 */
public with sharing class AssignSeatsBody {
  public Map<String, Object> fields = new Map<String, Object>();
  public List<ElectiveSeatSaves.SeatIn> seats;

  /** The body as sent, by its fields' own names (elective_set is the web address's field). */
  @SuppressWarnings('PMD.FieldNamingConventions')
  private class AsSent {
    String season;
    String week;
    String elective_set;
    String seen;
    String confirm;
    List<ElectiveSeatSaves.SeatIn> seats;
    List<ElectiveSeatSaves.DroppedIn> dropped;
    List<Id> closed;
  }

  /** The body as sent, read; null when it can't be read this way (it is then read the usual way). */
  public static AssignSeatsBody read(String text) {
    AsSent sent;
    try {
      sent = (AsSent) JSON.deserializeStrict(text, AsSent.class);
    } catch (Exception e) {
      return null;
    }
    if (sent == null || sent.seats == null) {
      return null;
    }
    AssignSeatsBody body = new AssignSeatsBody();
    body.seats = sent.seats;
    body.fields.put(
      'seats',
      AgentRequestInOrder.digestOf(
        new Map<String, Object>{ 'seats' => sent.seats }
      )
    );
    body.given('season', sent.season);
    body.given('week', sent.week);
    body.given('elective_set', sent.elective_set);
    body.given('seen', sent.seen);
    body.given(AgentAskFirst.FIELD, sent.confirm);
    body.given('dropped', sent.dropped);
    body.given('closed', sent.closed);
    return body;
  }

  /** A field as sent; one left out stays out. */
  private void given(String field, Object value) {
    if (value != null) {
      fields.put(field, value);
    }
  }
}
