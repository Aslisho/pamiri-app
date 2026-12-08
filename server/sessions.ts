/**
 * Signing a user out on every device, for example after a password change or
 * reset, so someone who knew the old password does not stay signed in.
 */
type Ender = (userId: string, keepSid?: string) => Promise<number>;

let ender: Ender = async () => 0;

export function setSessionEnder(fn: Ender) {
  ender = fn;
}

export async function endUserSessions(userId: string, keepSid?: string): Promise<number> {
  try {
    return await ender(userId, keepSid);
  } catch (e: any) {
    console.error("Could not end the user's other sessions:", e?.message || e);
    return 0;
  }
}
