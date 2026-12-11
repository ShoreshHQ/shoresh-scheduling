/**
 * AgentSeen, what the AI hands back as seen (CORE-6.26): a ticket left out or blank is refused in
 * the verb's own words; a value is kept exactly, and only one left out is refused.
 */
@IsTest
private class AgentSeenTest {
  private static final String SAY = 'Send the seen you read.';

  private static String refusalOf(Map<String, Object> body, Boolean ticket) {
    try {
      if (ticket) {
        AgentSeen.ticket(body, SAY);
      } else {
        AgentSeen.value(body, SAY);
      }
    } catch (SchedulingException e) {
      return e.getMessage();
    }
    return null;
  }

  @IsTest
  static void aTicketLeftOutOrBlankIsRefusedInTheVerbsWords() {
    Assert.areEqual(
      SAY,
      refusalOf(new Map<String, Object>(), true),
      'left out'
    );
    Assert.areEqual(
      SAY,
      refusalOf(new Map<String, Object>{ 'seen' => null }, true),
      'null'
    );
    Assert.areEqual(
      SAY,
      refusalOf(new Map<String, Object>{ 'seen' => '  ' }, true),
      'blank'
    );
    Assert.areEqual(
      'The seen is text, like "seen": "Week 2".',
      refusalOf(new Map<String, Object>{ 'seen' => 3 }, true),
      'not text: refused as any field that is not text'
    );
  }

  @IsTest
  static void aTicketIsReadAsTextFromItsField() {
    Assert.areEqual(
      '2026-06-29:3,2026-06-30:1',
      AgentSeen.ticket(
        new Map<String, Object>{ 'seen' => ' 2026-06-29:3,2026-06-30:1 ' },
        SAY
      )
    );
    Assert.areEqual(
      '2026-06-29:3',
      AgentSeen.ticket(
        new Map<String, Object>{ 'revision' => '2026-06-29:3' },
        'revision',
        SAY
      )
    );
    Assert.areEqual(
      SAY,
      refusalOf(new Map<String, Object>{ 'revision' => '2026-06-29:3' }, true),
      'Another field is not the seen'
    );
  }

  @IsTest
  static void aValueIsKeptExactlyAndOnlyOneLeftOutIsRefused() {
    Assert.areEqual(
      SAY,
      refusalOf(new Map<String, Object>(), false),
      'left out'
    );
    Assert.areEqual(
      SAY,
      refusalOf(new Map<String, Object>{ 'seen' => null }, false),
      'null'
    );
    Assert.areEqual(
      '',
      AgentSeen.value(new Map<String, Object>{ 'seen' => '' }, SAY),
      'Read empty is still seen'
    );
    Assert.areEqual(
      ' Tuesday  ',
      AgentSeen.value(new Map<String, Object>{ 'seen' => ' Tuesday  ' }, SAY),
      'Spaces kept'
    );
    Assert.areEqual(
      '2',
      AgentSeen.value(new Map<String, Object>{ 'seen' => 2 }, SAY),
      'A number as its text'
    );
  }
}
