// Wrangler hands a .bin import to the Worker as its bytes.
declare module "*.bin" {
  const bytes: ArrayBuffer;
  export default bytes;
}
