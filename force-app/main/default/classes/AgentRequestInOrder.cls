/**
 * A request as the ask-first ticket reads it (docs/protocol/api.md API-1.106): its fields in name
 * order, and the fields of every map inside them too (a seat's), so the order they come in never
 * changes the ticket. The ticket takes it as a digest (digestOf), read a piece at a time, so a
 * large camp's request (600 campers' 12,000 seats) is never held again as one text (CORE-6.22).
 */
public with sharing class AgentRequestInOrder {
  // Text gathered before it is folded into the digest: about 50,000 characters at a time.
  private static final Integer PIECE = 50000;

  /** The request's fields in name order, so their order (or theirs inside) never changes the ticket. */
  public static String of(String body) {
    Object parsed = JSON.deserializeUntyped(body);
    if (!(parsed instanceof Map<String, Object>)) {
      return body;
    }
    InOrder text = new InOrder(false);
    fields((Map<String, Object>) parsed, text);
    return text.whole();
  }

  /**
   * The request as of() reads it (body: as sent, already read), as a SHA-256 digest in hex: the
   * same request in any order gives the same digest, any other request another.
   */
  public static String digestOf(Map<String, Object> body) {
    InOrder text = new InOrder(true);
    fields(body, text);
    return text.digest();
  }

  private static void fields(Map<String, Object> given, InOrder text) {
    List<String> keys = new List<String>(given.keySet());
    keys.sort();
    for (Integer i = 0; i < keys.size(); i++) {
      text.add((i == 0 ? '' : '\n') + keys[i] + '=');
      write(given.get(keys[i]), text);
    }
  }

  /** A field's value with every map in it in name order too (a seat's fields, say). */
  private static void write(Object value, InOrder text) {
    if (value instanceof List<Object>) {
      writeList((List<Object>) value, text);
    } else if (value instanceof Map<String, Object>) {
      writeMap((Map<String, Object>) value, text);
    } else {
      text.add(quoted(value));
    }
  }

  private static void writeList(List<Object> items, InOrder text) {
    text.add('[');
    for (Integer i = 0; i < items.size(); i++) {
      text.add(i == 0 ? '' : ',');
      write(items[i], text);
    }
    text.add(']');
  }

  private static void writeMap(Map<String, Object> given, InOrder text) {
    List<String> keys = new List<String>(given.keySet());
    keys.sort();
    text.add('{');
    for (Integer i = 0; i < keys.size(); i++) {
      text.add((i == 0 ? '' : ',') + quoted(keys[i]) + ':');
      write(given.get(keys[i]), text);
    }
    text.add('}');
  }

  /**
   * A value as JSON. Plain text (printable, no quote or backslash) is the same in JSON with its
   * quotes round it, so it skips the serializer: a large camp's seats are mostly that.
   */
  private static String quoted(Object value) {
    if (value instanceof String) {
      String text = (String) value;
      if (text.isAsciiPrintable() && !text.containsAny('"\\')) {
        return '"' + text + '"';
      }
    }
    return JSON.serialize(value);
  }

  /** The request's text in order: kept whole (of), or folded into a digest a piece at a time. */
  private class InOrder {
    private Boolean digesting;
    private List<String> pieces = new List<String>();
    private Integer size = 0;
    private Blob folded;

    InOrder(Boolean digesting) {
      this.digesting = digesting;
    }

    void add(String text) {
      pieces.add(text);
      size += text.length();
      if (digesting && size >= PIECE) {
        fold();
      }
    }

    String whole() {
      return String.join(pieces, '');
    }

    /** Each piece folded into the digest of everything before it, so every piece counts, in order. */
    private void fold() {
      String piece =
        (folded == null ? '' : EncodingUtil.convertToHex(folded)) +
        String.join(pieces, '');
      folded = Crypto.generateDigest('SHA-256', Blob.valueOf(piece));
      pieces.clear();
      size = 0;
    }

    String digest() {
      fold();
      return EncodingUtil.convertToHex(folded);
    }
  }
}
