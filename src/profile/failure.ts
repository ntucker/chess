/** Why part of a list could not be worked out, and a way to try it again. */
export interface Failure {
  readonly error: Error;
  readonly retry: () => unknown;
}
