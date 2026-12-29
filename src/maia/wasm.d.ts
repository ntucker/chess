/** WebAssembly packed into a worker's script (scripts/build-maia-workers.mjs). */
declare module '*.wasm' {
  const bytes: Uint8Array<ArrayBuffer>;
  export default bytes;
}
