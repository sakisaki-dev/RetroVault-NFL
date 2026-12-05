/**
 * iOS only raises the keyboard for a focus that happens inside the user's gesture. The search dialog focuses its
 * input a frame later, so focus a stand-in input now; focus moving from it to the real input keeps the keyboard up.
 */
export const primeKeyboard = () => {
  const el = document.createElement('input');
  el.setAttribute('aria-hidden', 'true');
  el.tabIndex = -1;
  el.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;pointer-events:none;';
  document.body.appendChild(el);
  el.focus({ preventScroll: true });
  window.setTimeout(() => el.remove(), 1500);
};
