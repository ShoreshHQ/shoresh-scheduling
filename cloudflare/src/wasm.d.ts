// Wrangler hands a .wasm import to the Worker as a module already compiled.
declare module "*.wasm" {
  const module: WebAssembly.Module;
  export default module;
}

// And a .bin import as its bytes.
declare module "*.bin" {
  const bytes: ArrayBuffer;
  export default bytes;
}
