import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

/**
 * Turns the screen off when the sleep timer ends (modules/plumcast-sleep, Android device admin, force-lock only).
 * On a TV box the box goes to standby and, with HDMI-CEC, the TV turns off too. Everything fails soft: without
 * the module (web, an old build) or the permission, nothing happens and the device's own sleep takes over.
 */
interface Native {
  canAsk(): boolean;
  isAllowed(): boolean;
  askToAllow(): boolean;
  turnOff(): boolean;
  revoke(): boolean;
}

const native = requireOptionalNativeModule<Native>('PlumcastSleep');

const call = (fn: (n: Native) => boolean): boolean => {
  if (!native) return false;
  try {
    return fn(native);
  } catch {
    return false;
  }
};

export const screenOff = {
  /** Android's permission screen exists here (not on web; maybe not on Fire TV). */
  canAsk: () => call((n) => n.canAsk()),
  isAllowed: () => call((n) => n.isAllowed()),
  /** Opens Android's permission screen over the app. */
  askToAllow: () => call((n) => n.askToAllow()),
  turnOff: () => call((n) => n.turnOff()),
  revoke: () => call((n) => n.revoke()),
};

/**
 * Whether the sleep timer may turn the TV off; read again whenever the app comes back (after Android's screen)
 * and a moment after `refreshSoon` (Android drops the permission shortly after revoke()).
 */
export function useScreenOffAllowed(): { allowed: boolean; refreshSoon: () => void } {
  const [allowed, setAllowed] = useState(screenOff.isAllowed);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setAllowed(screenOff.isAllowed());
    });
    return () => sub.remove();
  }, []);
  const refreshSoon = () => setTimeout(() => setAllowed(screenOff.isAllowed()), 600);
  return { allowed, refreshSoon };
}
