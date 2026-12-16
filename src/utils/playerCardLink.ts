import { afterBack } from './overlayHistory';

/**
 * Opens a player's card (PlayerDetailCard) from anywhere: a tap on a stadium figure or a ticker name (owner: "always
 * open the player card, then we can decide if we want the deep dive"). The quick-look layer (peek/PlayerPeek.tsx, loaded
 * by a LazyHost that this event wakes) shows it; a request made before that chunk arrives waits in `pending`.
 */
export const OPEN_PLAYER_CARD_EVENT = 'rv:open-player-card';
let pending: string | null = null;
export const takePendingCard = () => {
  const k = pending;
  pending = null;
  return k;
};
export const openPlayerCard = (key: string) => {
  pending = key;
  window.dispatchEvent(new CustomEvent(OPEN_PLAYER_CARD_EVENT, { detail: { key } }));
};

/*
 * The open card rides in the hash (#stats/players?card=QB:Name): linkable, and a reload or relaunch reopens it (UX audit
 * 4.8). It is written in place (replaceState keeps history.state, so a phone's overlay entry stays what it is): Back
 * closes the card through the dialog layer, and closing it takes `card` out of the entry again, so no entry is added.
 * The hash router ignores the param (hashRoute parseHash), so it never counts as a route change.
 */
export const hashCard = (): string | null => {
  const h = window.location.hash;
  const i = h.indexOf('?');
  return i < 0 ? null : new URLSearchParams(h.slice(i + 1)).get('card');
};
/** Sets `card` in the hash in place; with `key` null, removes it (only when `only` is still the card named there) */
export const writeHashCard = (key: string | null, only?: string) => afterBack(() => writeNow(key, only));
const writeNow = (key: string | null, only?: string) => {
  const h = window.location.hash;
  const [path, query] = h.split('?');
  if (!path.replace(/^#\/?/, '')) return; // the bare landing: nothing to hang it on
  const q = new URLSearchParams(query ?? '');
  if (key) q.set('card', key);
  else if (q.has('card') && (!only || q.get('card') === only)) q.delete('card');
  else return;
  const s = q.toString();
  const next = `${path}${s ? `?${s}` : ''}`;
  if (next !== h) window.history.replaceState(window.history.state, '', next);
};
/** The card named in the hash (a link, a reload): takes it out of the address and opens it */
export const openCardFromHash = () => {
  const key = hashCard();
  if (!key) return;
  writeHashCard(null);
  openPlayerCard(key);
};
