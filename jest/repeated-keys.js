/**
 * A list that gives two of its rows the same key fails the test that drew it. Lightning only logs
 * it, and can then mix the rows up when the list changes: put back, that mistake on the four "Not
 * placed" lists passed every test (#861). A test that replaces console.error itself isn't covered
 * while it does.
 */
const REPEATED = /Duplicated "key" attribute value/;

let found = [];

const log = console.error;
console.error = (...said) => {
  found.push(...said.map(String).filter((text) => REPEATED.test(text)));
  log.apply(console, said);
};

afterEach(() => {
  const [first] = found;
  found = [];
  if (first) {
    throw new Error(first);
  }
});
