// A stand-in for each Apex method in jest/apex-stand-ins-list.js, for every test file, so a suite
// that only needs the import to exist does not declare one. A stand-in is a jest.fn that answers
// with a resolved promise, as an Apex import nobody mocked does (@lwc/jest-transformer's fallback),
// so a component's `.then` on it works. A suite's own jest.mock for the method replaces it.
// A method not in the list stays what it was: the transformer's fallback, which has no recorded
// calls; and a name that no Apex class has fails jest/__tests__/apexStandIns.test.js.
// Each test file gets its own copies, as a jest.mock in the file would give.
const list = require("./apex-stand-ins-list");

for (const [apexClass, methods] of Object.entries(list)) {
  for (const method of methods) {
    jest.doMock(
      `@salesforce/apex/${apexClass}.${method}`,
      () => ({ default: jest.fn(() => Promise.resolve()) }),
      { virtual: true }
    );
  }
}
