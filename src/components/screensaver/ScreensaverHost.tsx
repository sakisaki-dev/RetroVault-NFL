import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { completeSpotifyLogin } from '@/utils/spotify';
import { liveFixtureScene } from '@/utils/liveGames';
import { fullscreenAskedAt, isNightRest, onScreensaverStart, saverDebug, saverSupported, useSaverIdle, useSaverNight } from '@/utils/screensaver';

const Screensaver = lazy(() => import('./Screensaver'));

const ACTIVITY = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'scroll', 'touchstart'] as const;

/**
 * Mounted once (pages/Index.tsx): starts the screensaver from the header button, or after the chosen idle minutes on a
 * desktop while the tab is visible. The screensaver itself is lazy, so nothing loads until it runs.
 */
const ScreensaverHost = () => {
  const [on, setOn] = useState(() => (saverDebug() && new URLSearchParams(location.search).has('saverScene')) || liveFixtureScene() !== null);
  const idle = useSaverIdle();
  const night = useSaverNight();
  const last = useRef(Date.now());

  // Start now (the menu's button) works on any screen; only the idle start checks for a big screen
  useEffect(
    () =>
      onScreensaverStart(() => {
        // full screen was just asked for: the show waits on black until the screen has grown, so it opens at full size
        if (Date.now() - fullscreenAskedAt() < 1000 && !document.fullscreenElement) setFitting(true);
        setOn(true);
      }),
    [],
  );
  const [fitting, setFitting] = useState(false);
  useEffect(() => {
    if (!fitting) return;
    let quiet = 0;
    const done = () => setFitting(false);
    // once the screen stops resizing; never longer than 1.5 s (a refused or slow full screen)
    const cap = window.setTimeout(done, 1500);
    const settle = () => {
      window.clearTimeout(quiet);
      quiet = window.setTimeout(done, 180);
    };
    window.addEventListener('resize', settle);
    document.addEventListener('fullscreenchange', settle);
    document.addEventListener('fullscreenerror', done);
    return () => {
      window.clearTimeout(cap);
      window.clearTimeout(quiet);
      window.removeEventListener('resize', settle);
      document.removeEventListener('fullscreenchange', settle);
      document.removeEventListener('fullscreenerror', done);
    };
  }, [fitting]);
  // dev only: ?saverScene=<kind> starts the show at once on that scene kind
  useEffect(() => {
    if (saverDebug() && new URLSearchParams(window.location.search).get('saverScene')) setOn(true);
  }, []);
  // back from Spotify's sign-in (the screensaver's now playing card): finish it and tidy the address
  useEffect(() => {
    void completeSpotifyLogin();
  }, []);

  useEffect(() => {
    if (on || !idle) return;
    last.current = Date.now();
    const bump = () => {
      last.current = Date.now();
    };
    ACTIVITY.forEach((e) => window.addEventListener(e, bump, { passive: true, capture: true }));
    const t = window.setInterval(() => {
      if (document.hidden || !saverSupported() || (night && isNightRest())) return bump();
      if (Date.now() - last.current >= idle * 60_000) setOn(true);
    }, 5_000);
    return () => {
      ACTIVITY.forEach((e) => window.removeEventListener(e, bump, { capture: true }));
      window.clearInterval(t);
    };
  }, [idle, on, night]);

  const close = useCallback(() => setOn(false), []);
  if (!on) return null;
  if (fitting) return <div className="fixed inset-0 z-[200] bg-black" aria-hidden="true" />;
  return (
    <Suspense fallback={<div className="fixed inset-0 z-[200] bg-black" aria-hidden="true" />}>
      <Screensaver onClose={close} />
    </Suspense>
  );
};

export default ScreensaverHost;
