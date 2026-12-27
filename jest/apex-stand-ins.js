// A stand-in for each Apex method in jest/apex-stand-ins-list.js, for every test file, so a suite
// that only needs the import to exist does not declare one. A stand-in is a plain jest.fn, which
// answers undefined until a test says otherwise: a screen that makes a call its test never set up
// fails there, as it did with the copy in each suite. (An Apex import nobody mocked answers with a
// resolved promise instead, @lwc/jest-transformer's fallback, and hides such a call.) A suite's own
// jest.mock for the method replaces it. A method not in the list stays that fallback; and a name
// that no Apex class has fails jest/__tests__/apexStandIns.test.js.
// Each test file gets its own copies, as a jest.mock in the file would give.
const list = require("./apex-stand-ins-list");

for (const [apexClass, methods] of Object.entries(list)) {
  for (const method of methods) {
    jest.doMock(
      `@salesforce/apex/${apexClass}.${method}`,
      () => ({ default: jest.fn() }),
      { virtual: true }
    );
  }
}
