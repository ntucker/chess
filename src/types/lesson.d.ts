// What a lesson file's module holds differs by platform (metro.transform.js):
// `lessonData` (src/resources/lessonData.ts) reads either. A side's shared
// file is the same.
declare module '*.lesson' {
  const file: unknown;
  export default file;
}
declare module '*.guides' {
  const file: unknown;
  export default file;
}
