import { useEffect } from 'react';
import api from '@/lib/api';
import {
  LIVE_TAX_STEP,
  markOnboardingStepDone,
  writeOnboardingState,
  type OnboardingModeState,
} from '@/lib/onboarding';

/** "Set your sales tax" is ticked by the store's real setting, never by a click on it. */
export function useSalesTaxStep(
  active: boolean,
  pathname: string,
  update: React.Dispatch<React.SetStateAction<OnboardingModeState>>,
): void {
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    api
      .get('/settings/taxes_enabled')
      .then((response) => {
        if (cancelled) return;
        const isSet = response.data?.setting?.value === 'true';
        update((prev) => {
          if (isSet) return markOnboardingStepDone('live', LIVE_TAX_STEP.id, undefined, prev);
          if (!prev.completedSteps.includes(LIVE_TAX_STEP.id)) return prev;
          const next = {
            ...prev,
            completedSteps: prev.completedSteps.filter((id) => id !== LIVE_TAX_STEP.id),
          };
          writeOnboardingState('live', next);
          return next;
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [active, pathname, update]);
}
