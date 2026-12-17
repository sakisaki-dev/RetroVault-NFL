import type { ReactNode } from 'react';
import { useStages } from '@/hooks/useStages';

/**
 * Renders its children `step` frames after the page around it mounted (one step = after the previous one painted, as a
 * transition), so a pane's first screenful appears at once and the sections below build in the following frames
 * instead of all inside the tap that opened it. `placeholder` holds the place meanwhile (nothing by default).
 */
const Later = ({ step = 1, placeholder = null, children }: { step?: number; placeholder?: ReactNode; children: ReactNode }) => {
  const stage = useStages(step);
  return <>{stage >= step ? children : placeholder}</>;
};

export default Later;
