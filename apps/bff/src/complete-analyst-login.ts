import type { CognitoLoginOptions } from './cognito-login';
import type { AnalystIdentity, createLiveSessionService } from './live-session';

type Callback = CognitoLoginOptions['completeLogin'];

export function completeAnalystLogin(
  verify: (input: Parameters<Callback>[0]) => Promise<{ accessToken: string; expiresAt: number; subject: string } | undefined>,
  resolveIdentity: (accessToken: string, signal: AbortSignal, subjectID: string) => Promise<AnalystIdentity | undefined>,
  sessions: ReturnType<typeof createLiveSessionService>,
): Callback {
  return async input => {
    const verified = await verify(input);
    if (!verified) return undefined;
    input.signal.throwIfAborted();
    const identity = await resolveIdentity(verified.accessToken, input.signal, verified.subject);
    if (!identity) return undefined;
    input.signal.throwIfAborted();
    return sessions.issue(identity, verified.accessToken, verified.expiresAt);
  };
}
