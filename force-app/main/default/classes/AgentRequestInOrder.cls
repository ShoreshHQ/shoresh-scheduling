/**
 * A request as the ask-first ticket reads it (docs/protocol/api.md API-1.106): its fields in name
 * order, and the fields of every map inside them too (a seat's), so the order they come in never
 * changes the ticket. Each map is put in name order and written out by Salesforce's own JSON, a
 * list a part at a time into a digest (digestOf), inside maps too, so a large camp's request (600
 * campers' 12,000 seats, a large week's cleared runs or their Undo) is neither walked token by
 * token nor held again as one text (CORE-6.22). Runs read typed (RunsBody) are written as
 * RunsBody.said writes them: every field the save takes, in one fixed order.
 */
public with sharing class AgentRequestInOrder {
  // Items of a list written out at once into the digest.
  private static final Integer AT_ONCE = 500;

  /** The request's fields in name order, so their order (or theirs inside) never changes the ticket. */
  public static String of(String body) {
    Object parsed = JSON.deserializeUntyped(body);
    if (!(parsed instanceof Map<String, Object>)) {
      return body;
    }
    Map<String, Object> given = (Map<String, Object>) parsed;
    List<String> keys = new List<String>(given.keySet());
    keys.sort();
    List<String> parts = new List<String>();
    for (String key : keys) {
      parts.add(key + '=' + JSON.serialize(inOrder(given.get(key))));
    }
    return String.join(parts, '\n');
  }

  /**
   * The request as of() reads it (body: as sent, already read), as a SHA-256 digest in hex: the
   * same request in any order gives the same digest, any other request another.
   */
  public static String digestOf(Map<String, Object> body) {
    Digest digest = new Digest();
    List<String> keys = new List<String>(body.keySet());
    keys.sort();
    for (Integer i = 0; i < keys.size(); i++) {
      digest.add((i == 0 ? '' : '\n') + keys[i] + '=');
      valueInto(body.get(keys[i]), digest);
    }
    return digest.hex();
  }

  /**
   * A value as JSON, its maps in name order, a list a part at a time, inside maps too (an Undo's
   * held runs, by schedule), so no large list is written out as one text.
   */
  private static void valueInto(Object value, Digest digest) {
    if (value instanceof List<SlotEdits.Run>) {
      runsInto((List<SlotEdits.Run>) value, digest);
    } else if (value instanceof List<Object>) {
      listInto((List<Object>) value, digest);
    } else if (value instanceof Map<String, Object>) {
      mapInto((Map<String, Object>) value, digest);
    } else {
      digest.add(JSON.serialize(value));
    }
  }

  /** A map as JSON, its fields in name order, each value written as valueInto writes it. */
  private static void mapInto(Map<String, Object> given, Digest digest) {
    List<String> keys = new List<String>(given.keySet());
    keys.sort();
    digest.add('{');
    for (Integer i = 0; i < keys.size(); i++) {
      digest.add((i == 0 ? '' : ',') + JSON.serialize(keys[i]) + ':');
      valueInto(given.get(keys[i]), digest);
    }
    digest.add('}');
  }

  /** Runs read typed (RunsBody), each as RunsBody.said writes it, a part at a time. */
  private static void runsInto(List<SlotEdits.Run> runs, Digest digest) {
    digest.add('runs[');
    for (Integer first = 0; first < runs.size(); first += AT_ONCE) {
      List<String> part = new List<String>();
      for (Integer i = first; i < Math.min(first + AT_ONCE, runs.size()); i++) {
        part.add(RunsBody.said(runs[i]));
      }
      digest.add((first == 0 ? '' : ',') + String.join(part, ','));
    }
    digest.add(']');
  }

  /** A list as JSON, its maps in name order, written a part at a time. */
  private static void listInto(List<Object> items, Digest digest) {
    digest.add('[');
    for (Integer first = 0; first < items.size(); first += AT_ONCE) {
      List<Object> part = new List<Object>();
      for (
        Integer i = first; i < Math.min(first + AT_ONCE, items.size()); i++
      ) {
        part.add(inOrder(items[i]));
      }
      String text = JSON.serialize(part);
      String inside = text.substring(1, text.length() - 1);
      digest.add(first == 0 ? inside : ',' + inside);
    }
    digest.add(']');
  }

  /** A value with every map in it in name order (Salesforce writes a map's keys as put). */
  private static Object inOrder(Object value) {
    if (value instanceof Map<String, Object>) {
      return mapInOrder((Map<String, Object>) value);
    }
    if (value instanceof List<Object>) {
      return listInOrder((List<Object>) value);
    }
    return value;
  }

  private static Map<String, Object> mapInOrder(Map<String, Object> given) {
    List<String> keys = new List<String>(given.keySet());
    keys.sort();
    Map<String, Object> ordered = new Map<String, Object>();
    for (String key : keys) {
      Object inside = given.get(key);
      ordered.put(key, isPlain(inside) ? inside : inOrder(inside));
    }
    return ordered;
  }

  private static List<Object> listInOrder(List<Object> given) {
    List<Object> ordered = new List<Object>();
    for (Object item : given) {
      ordered.add(isPlain(item) ? item : inOrder(item));
    }
    return ordered;
  }

  private static Boolean isPlain(Object value) {
    return !(value instanceof Map<String, Object> ||
    value instanceof List<Object>);
  }

  /** Text folded into a SHA-256 digest a piece at a time, each piece after the digest before it. */
  private class Digest {
    private Blob folded;

    void add(String piece) {
      folded = Crypto.generateDigest(
        'SHA-256',
        Blob.valueOf(
          (folded == null ? '' : EncodingUtil.convertToHex(folded)) + piece
        )
      );
    }

    String hex() {
      return folded == null
        ? EncodingUtil.convertToHex(
            Crypto.generateDigest('SHA-256', Blob.valueOf(''))
          )
        : EncodingUtil.convertToHex(folded);
    }
  }
}
