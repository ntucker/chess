import { decodeBase64, encodeBase64 } from '@/files/base64';

import type { PositionReading } from './maia';
import type { MaiaRequest, MaiaResponse } from './maia.worker';

// What the app and Android's web view (NetworkView.tsx) send each other: the
// worker's messages, as JSON can carry them.

type LoadRequest = Extract<MaiaRequest, { readonly file: ArrayBuffer }>;
export type SentRequest =
  Exclude<MaiaRequest, LoadRequest> | (Omit<LoadRequest, 'file'> & { readonly file: string });

export const packRequest = (request: MaiaRequest): SentRequest =>
  'file' in request ? { ...request, file: encodeBase64(request.file) } : request;
export const unpackRequest = (request: SentRequest): MaiaRequest =>
  'file' in request ? { ...request, file: decodeBase64(request.file).buffer } : request;

type SentReading = Omit<PositionReading, 'fingerprint'> & {
  readonly fingerprint: readonly number[];
};
type ErrorResponse = Extract<MaiaResponse, { readonly error: string }>;
export type SentResponse = ErrorResponse | { readonly id: number; readonly reading?: SentReading };

export function packResponse(response: MaiaResponse): SentResponse {
  if ('error' in response || !response.reading) return response as SentResponse;
  const { id, reading } = response;
  return { id, reading: { ...reading, fingerprint: Array.from(reading.fingerprint) } };
}
export function unpackResponse(response: SentResponse): MaiaResponse {
  if ('error' in response || !response.reading) return response as MaiaResponse;
  const { id, reading } = response;
  return { id, reading: { ...reading, fingerprint: Float32Array.from(reading.fingerprint) } };
}
