import { checkInClock } from '../shared/protocol.ts';
import type { CheckInView, Role } from '../shared/protocol.ts';
import type { Grant, GrantAccess } from './grant.ts';
import { checkInGame, KuroError, requestDataToken } from './kuro.ts';

export function checkInView(grant: Grant, signed?: boolean): CheckInView {
  const { day } = checkInClock();
  const state = grant.checkIn;
  const attempted = state?.attempted === day;
  const done = attempted && !state.failure ? true : signed;
  return { day, time: state?.time, done, failure: attempted && !done ? state.failure : undefined };
}

export async function runCheckIn(access: GrantAccess, grant: Grant, role: Role, signal: AbortSignal, manual: boolean) {
  const { day, time } = checkInClock();
  const state = grant.checkIn ?? {};
  if (!manual && (!state.time || time < state.time)) return;
  if (state.attempted === day && (!manual || !state.failure)) return;

  const assertCurrent = () => {
    access.assertCurrent();
    if (checkInClock().day !== day) throw new KuroError('cancelled');
  };
  assertCurrent();
  try {
    try {
      await checkInGame(grant, role, day, signal, assertCurrent);
    } catch (error) {
      if (!(error instanceof KuroError) || error.code !== 'data-expired') throw error;
      assertCurrent();
      grant.dataToken = await requestDataToken(grant, role, signal);
      assertCurrent();
      await checkInGame(grant, role, day, signal, assertCurrent);
    }
    delete state.failure;
  } catch (error) {
    if (!(error instanceof KuroError) || error.code === 'cancelled' || error.code === 'login-expired') throw error;
    state.failure = error.code;
  }
  state.attempted = day;
  grant.checkIn = state;
  await access.save(grant);
}
