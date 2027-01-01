/**
 * The tests' page, with Node's own web tools instead of the page's: the connector runs in Node, so
 * a test that goes over a real connection uses the same fetch, addresses and headers it does.
 */
const PageEnvironment = require("../../../jest/page-environment");

module.exports = class extends PageEnvironment {
  async setup() {
    await super.setup();
    Object.assign(this.global, {
      ...{ fetch, Headers, Request, Response },
      ...{ URL, URLSearchParams, AbortController, AbortSignal, structuredClone }
    });
  }
};
