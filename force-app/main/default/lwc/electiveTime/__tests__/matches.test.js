import { matches } from "../matches";

it.each([
  ["Zoë Fernwood", "zoe", true],
  ["Zoë Fernwood", "fern zo", true],
  ["Zoë Fernwood", "Zoë", true],
  ["Zoë Fernwood", "fern x", false],
  ["", "a", false]
])("%s, typed %s: %s", (name, typed, found) => {
  expect(matches(name, typed)).toBe(found);
});
