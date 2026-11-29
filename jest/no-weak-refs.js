// LWC's development build makes a WeakRef to every component on every render, for hot reload
// (@lwc/engine-dom, setActiveVM; nothing here uses it, and a production build doesn't). V8 keeps
// each WeakRef's target alive until the current job ends, and a Jest test file is one long job, so
// every page a file's tests rendered stayed in memory: shoreshCampSetup.test.js kept about 20 MB a
// test and reached 4 GB, near Node's limit (review 2026-11-29, measured with forced collection).
// A WeakRef that never returns its target does the same job for LWC: it only uses them to find
// components to swap. Tests only, like jest/no-finalizers.js.
globalThis.WeakRef = class {
  deref() {
    return undefined;
  }
};
