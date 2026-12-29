import { useController } from '@data-client/react';
import { ResponseType, useAuthRequest } from 'expo-auth-session';
import { useState } from 'react';

import { signInLichess } from '@/resources/accounts';

import {
  ACCESS_DENIED,
  LICHESS_CLIENT_ID,
  LICHESS_DISCOVERY,
  LICHESS_SCOPES,
  lichessRedirectUri,
  savePendingSignIn,
} from './oauth';

/** How a sign-in stands: not started or done, waiting on lichess, or failed. */
export type SignInState = 'idle' | 'signing-in' | 'failed';

/**
 * Signs in with lichess: `signIn` opens lichess's sign-in page (a popup on
 * the web, the system browser on the phone), then trades its answer for a
 * token and saves the account (`signInLichess`). Closing the page without
 * signing in leaves things as they were. On the web the popup trades the
 * answer itself (`savePendingSignIn`, src/components/LichessReturn.tsx),
 * since lichess's page cuts it off from this one, which then takes in the
 * saved account as it takes in another tab's (`AccountsSync`): here the
 * popup reads as closed at once, and the state goes back to idle. So the
 * learner can press again while the first popup is still on lichess: each
 * web press therefore gets a request of its own (`randomState`), whose saved
 * sign-in replaces the earlier one, and the earlier popup's answer reads as
 * replaced (`finishSignIn`).
 *
 * ```ts
 * const { signIn, state } = useLichessSignIn();
 * ```
 */
export function useLichessSignIn() {
  const ctrl = useController();
  const [state, setState] = useState<SignInState>('idle');
  // The request's own until a web press; then a new one for each, which makes useAuthRequest build
  // a new request: a new verifier and sign-in address too.
  const [oauthState, setOauthState] = useState<string>();
  const [request, , promptAsync] = useAuthRequest(
    {
      clientId: LICHESS_CLIENT_ID,
      state: oauthState,
      redirectUri: lichessRedirectUri(),
      responseType: ResponseType.Code,
      scopes: LICHESS_SCOPES,
      usePKCE: true,
    },
    LICHESS_DISCOVERY,
  );
  const signIn = async () => {
    if (!request?.codeVerifier) return;
    setState('signing-in');
    if (process.env.EXPO_OS === 'web') {
      const { state: answer, codeVerifier, redirectUri } = request;
      savePendingSignIn({ state: answer, codeVerifier, redirectUri });
      setOauthState(randomState());
    }
    try {
      const result = await promptAsync();
      if (result.type === 'error') {
        // The learner's own no needs no report.
        if (result.error?.code !== ACCESS_DENIED) console.error(result.error);
        setState('failed');
        return;
      }
      if (result.type === 'success') {
        await ctrl.fetch(signInLichess, {
          code: result.params.code,
          codeVerifier: request.codeVerifier,
          redirectUri: request.redirectUri,
        });
      }
      setState('idle');
    } catch (error) {
      console.error(error);
      setState('failed');
    }
  };
  // Not until the request for the latest state is built, so a press never reopens the last one.
  const ready = request && (oauthState === undefined || request.state === oauthState);
  return { signIn: ready ? signIn : undefined, state };
}

/**
 * A new OAuth `state` for a web press: 16 random bytes from
 * `getRandomValues`, since `randomUUID` needs a secure page.
 */
const randomState = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
