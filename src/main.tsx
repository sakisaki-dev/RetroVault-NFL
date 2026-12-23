import { installAppIcon } from "./utils/appIcon";
import { installTapLog } from './utils/tapLog';
import TapLogHost from './components/taplog/TapLogHost';
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import CrashScreen from "./components/CrashScreen";
import "./index.css";
import { installPressFeedback } from "./utils/motion";
import { installTapHaptics } from "./utils/haptics";
import { installHero } from "./utils/hero";
import { installScrollPause } from "./utils/scrollPause";
import { installIdleLoops } from "./utils/idleLoops";
import { initPinScroll } from "./utils/pinScroll";
import { installNflStorage, IS_NFL } from "./config/edition";
import { prewarmData } from "./utils/dataStore";
import { installFreshBuild } from "./utils/freshBuild";
import { startLiveLayer } from "./utils/liveLayer";

// "ResizeObserver loop completed with undelivered notifications" is a benign browser notice (a layout settled over two
// frames), not a failure: keep it out of the error stream and the crash log (STATS-18 / MISC-27)
window.addEventListener(
  "error",
  (e) => {
    if (/ResizeObserver loop/.test(e.message)) e.stopImmediatePropagation();
  },
  true,
);

// A new deploy replaces the hashed code and style files: a page left open since the last build then asks for files that
// are gone ("Unable to preload CSS for /assets/clubSeason-….css"). Reload onto the new build once instead of failing;
// a second failure within a minute falls through to the tab's reload card. Local data lives in storage and is untouched.
window.addEventListener("vite:preloadError", (e) => {
  let last = 0;
  try {
    last = Number(sessionStorage.getItem("rv-preload-reload")) || 0;
  } catch {
    /* storage blocked: reload anyway, the page-load guard below still holds */
  }
  if (Date.now() - last < 60_000) return;
  try {
    sessionStorage.setItem("rv-preload-reload", String(Date.now()));
  } catch {
    /* ignore */
  }
  e.preventDefault();
  window.location.reload();
});

// The NFL edition keeps its browser storage under its own prefix (before anything reads it)
installNflStorage();

// The NFL edition swaps the Silkscreen pixel font for the site's display type (src/nflFont.css)
if (IS_NFL) {
  document.documentElement.classList.add("nfl-ed");
  import("./nflFont.css");
}

// The league sheet and the core extras start downloading now, not when the first tab has rendered (dataStore.ts)
// The Collection prices cards from the small latest-prices file: when it is the open tab, that own file starts now too.
const hash = window.location.hash;
prewarmData([
  "data/initial-data.csv",
  "data/core/extras.json",
  "private-sprites/nfl/core.json",
  // what every tab's ratings, search and cards read once it mounts (the lazy hosts used to ask for these at boot)
  "data/sprites.json",
  "data/legends.json",
  "data/game-exclusions.json",
  "data/league/season_ovr.json",
  "data/nfl/career_rating.json",
  "data/league/content.json",
  ...(/^#\/?collection/.test(hash) ? ["data/market-latest.json"] : []),
  // the Fantasy page and the Team Lab read these on mount (what they hold is fetched once, shared by the readers)
  ...(/^#\/?(fantasy|lab)/.test(hash)
    ? ["data/nfl/lab.json", "data/nfl/depth_charts.json", "data/league/upcoming.json", "data/nfl/injuries.json", ...(/^#\/?fantasy/.test(hash) ? ["data/nfl/fantasy.json"] : []), ...(/^#\/?fantasy\/trade/.test(hash) ? ["data/market-latest.json"] : [])]
    : []),
]);
// ...and the Fantasy hub's code starts loading beside them, so it is parsed by the time the data is in
if (IS_NFL && /^#\/?fantasy/.test(hash)) void import("./components/fantasy/hub/FantasyHub");

// Tap feedback for every button, chip, row and card (src/utils/motion.ts)
installPressFeedback();
installTapHaptics();
// Hero transitions: the tapped thing flies into the next screen (utils/hero.ts). Before the router listens, so a Back is seen first
installHero();
installScrollPause();
installIdleLoops();
// The Home Screen icon colourway picked in Milestones (utils/appIcon.ts)
installAppIcon();
// Pinned table columns get their edge shadow once the table has scrolled sideways
initPinScroll();

// The pre-JS splash in index.html leaves once React has committed its first screen (a frame later, so it has painted)
const BootDone = () => {
  useEffect(() => {
    const id = requestAnimationFrame(() => requestAnimationFrame(() => (window as unknown as { __rvBootDone?: () => void }).__rvBootDone?.()));
    return () => cancelAnimationFrame(id);
  }, []);
  return null;
};

// A render error shows what broke (and a reload button) instead of a blank page
// An open copy (a Home Screen app kept in memory) moves to the newest build on its next return
installFreshBuild();

// ESPN's live numbers (box scores, injuries, standings) over the static data, after first paint (utils/liveLayer.ts)
startLiveLayer();

// Every tap and page change, kept on this device for the Tap log (utils/tapLog.ts)
installTapLog();

createRoot(document.getElementById("root")!).render(
  <CrashScreen>
    <App />
    <BootDone />
    <TapLogHost />
  </CrashScreen>,
);

