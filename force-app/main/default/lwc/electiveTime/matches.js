const plain = (text) =>
  String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** Whether every word typed is in the name, in any order. */
export const matches = (name, typed) =>
  plain(typed)
    .split(/\s+/)
    .every((word) => plain(name).includes(word));
