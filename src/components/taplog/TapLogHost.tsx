import { useEffect, useState } from 'react';
import { lazyRetry } from '@/utils/lazyRetry';
import { TAPLOG_OPEN } from '@/utils/tapLog';

const TapLogPanel = lazyRetry(() => import('./TapLogPanel'));

/** Opens the Tap log panel (its code loads on first open) when More › Tap log, Option+T or ?taps asks for it. */
const TapLogHost = () => {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const on = () => {
      TapLogPanel.preload().then(() => (setMounted(true), setOpen(true)));
    };
    window.addEventListener(TAPLOG_OPEN, on);
    return () => window.removeEventListener(TAPLOG_OPEN, on);
  }, []);
  return mounted ? <TapLogPanel open={open} onOpenChange={setOpen} /> : null;
};

export default TapLogHost;
