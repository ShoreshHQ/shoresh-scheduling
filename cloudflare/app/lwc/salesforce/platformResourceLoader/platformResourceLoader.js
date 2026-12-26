/** A page-wide style or script, once, from this page's own files. */
const asked = new Map();

const LONGEST_WAIT = 15000;

function load(address, make) {
  if (!asked.has(address)) {
    asked.set(
      address,
      new Promise((resolve, reject) => {
        const el = make();
        const fail = () => {
          late.removeEventListener("abort", fail);
          el.remove();
          asked.delete(address);
          console.error(`${address} didn't come`);
          // A file of this page's own, which a new version of the page may have taken away: reloading helps.
          reject(
            Object.assign(new Error("Reload the page and try again."), {
              ownWords: true
            })
          );
        };
        const late = AbortSignal.timeout(LONGEST_WAIT);
        late.addEventListener("abort", fail);
        el.addEventListener("load", () => {
          late.removeEventListener("abort", fail);
          resolve();
        });
        el.addEventListener("error", fail);
        document.head.appendChild(el);
      })
    );
  }
  return asked.get(address);
}

export function loadStyle(_component, address) {
  return load(address, () =>
    Object.assign(document.createElement("link"), {
      rel: "stylesheet",
      href: address
    })
  );
}

export function loadScript(_component, address) {
  return load(address, () =>
    Object.assign(document.createElement("script"), { src: address })
  );
}
