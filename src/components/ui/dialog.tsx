import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";
import { mergeRefs, useSwipeToDismiss } from "@/hooks/useSwipeToDismiss";
import { pushOverlay } from "@/utils/overlayHistory";
import { reducedMotion } from "@/utils/motion";

const Dialog = DialogPrimitive.Root;

const DialogTrigger = DialogPrimitive.Trigger;

const DialogPortal = DialogPrimitive.Portal;

const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => {
  // UX audit 3.13: a dialog that mounts while the phone search sheet is still open or closing (a result was tapped)
  // opens over a backdrop that is already dark, so its own fade-in is skipped (index.css, .dlg-overlay--from-search)
  const fromSearch = React.useRef(typeof document !== "undefined" && document.documentElement.dataset.searchOpen !== undefined).current;
  return (
    <DialogPrimitive.Overlay
      ref={ref}
      className={cn(
        "dlg-overlay fixed inset-0 z-50 bg-black/80",
        fromSearch && "dlg-overlay--from-search",
        className,
      )}
      {...props}
    />
  );
});
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

interface DialogContentProps extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  /** Swipe down to close on touch screens (on by default) */
  swipeToClose?: boolean;
  /** Hide the built-in close button (the dialog draws its own; swipe still closes) */
  hideClose?: boolean;
  /** Swipe-to-close hands the release to onOpenChange where the finger left it (the dialog runs its own exit) */
  swipeHandoff?: boolean;
  /**
   * Extra classes for this dialog's backdrop. Style the backdrop through this, never with a `:has(+ .my-dialog)`
   * rule: a sibling `:has()` makes every modal open restyle the whole page (Radix inserts focus guards into <body>).
   */
  overlayClassName?: string;
  /**
   * On phones (up to 640 px) the dialog becomes a bottom sheet: full width, anchored to the bottom edge with rounded
   * top corners and the grab handle, sliding up from below and back down to close (index.css, .dlg--psheet). For big,
   * content-heavy dialogs (the player card); small confirmations stay centred.
   */
  phoneSheet?: boolean;
  /**
   * Phones: also swipe right to close (a full-screen card or page-like dialog). The panel follows the finger and the
   * page shows behind it; drags from the left 24 px (the system's own Back swipe) and on sideways scrollers are left alone.
   */
  swipeRight?: boolean;
  /**
   * Phone sheets only: close by playing the exit first. The tap starts a compositor slide-down (and the backdrop's fade)
   * on the very next frame, and React's close (the page under re-rendering, unmount, history) runs once it has ended,
   * in a transition, instead of in the tap's own task where it held the first frame back. `onStart` runs in the tap, as
   * the slide starts (the card's name flying home). X, Back, Escape and a tap on the backdrop take this path; a swipe
   * (already moving with the finger) and a close from code (the parent clearing its state) keep the CSS exit.
   */
  closeFirst?: { ms?: number; onStart?: (ms: number) => void };
}

/** The phone sheet's slide-down when it closes first (ms) */
export const CLOSE_FIRST_MS = 250;
const DRAWER_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";


/*
 * Play-first close for a phone sheet (DialogContentProps.closeFirst). begin() runs in the tap: it swallows Radix's
 * close, starts the WAAPI slide + fade and returns true; when they finish (or a timer, if the tab is hidden) the real
 * close is clicked through in a transition. Everything is undone if the sheet is shown again or the close is refused.
 */
const useCloseFirst = (
  cfg: DialogContentProps["closeFirst"],
  nodeRef: React.MutableRefObject<HTMLElement | null>,
  overlayRef: React.RefObject<HTMLDivElement>,
  closeRef: React.RefObject<HTMLButtonElement>,
  node: HTMLElement | null,
) => {
  const c = React.useRef(cfg);
  c.current = cfg;
  const st = React.useRef({ closing: false, commit: false, set: false, anims: [] as Animation[], timer: 0, guard: 0 }).current;
  const restore = React.useCallback(() => {
    window.clearTimeout(st.timer);
    window.clearTimeout(st.guard);
    st.anims.splice(0).forEach((a) => {
      try {
        a.cancel();
      } catch {
        /* gone */
      }
    });
    const n = nodeRef.current;
    if (n) {
      n.style.pointerEvents = "";
      if (st.set) {
        delete n.dataset.swiped;
        delete n.dataset.closeFirst;
      }
    }
    if (overlayRef.current) {
      overlayRef.current.style.pointerEvents = "";
      delete overlayRef.current.dataset.closeFirst;
    }
    st.set = false;
    st.closing = false;
    st.commit = false;
  }, [st, nodeRef, overlayRef]);
  const begin = React.useCallback((): boolean => {
    if (st.commit) return false;
    if (st.closing) return true;
    const n = nodeRef.current;
    const o = overlayRef.current;
    if (!c.current || !n || n.dataset.state !== "open" || n.dataset.swiped !== undefined) return false;
    if (typeof n.animate !== "function" || reducedMotion() || !window.matchMedia("(max-width: 640px)").matches) return false;
    st.closing = true;
    st.set = true;
    const ms = c.current.ms ?? CLOSE_FIRST_MS;
    n.style.pointerEvents = "none";
    if (o) o.style.pointerEvents = "none";
    // The CSS exit (rv-psheet-out) must not also run once Radix flips to closed: the swiped fade is a hold at the end
    n.dataset.swiped = "";
    n.dataset.closeFirst = "";
    if (o) o.dataset.closeFirst = "";
    try {
      c.current.onStart?.(ms);
    } catch {
      /* a flight that fails is no reason to keep the sheet open */
    }
    const timing: KeyframeAnimationOptions = { duration: ms, easing: DRAWER_EASE, fill: "forwards" };
    const a = n.animate([{ translate: "0 100%" }], timing);
    st.anims.push(a);
    if (o) st.anims.push(o.animate([{ opacity: 0 }], timing));
    const commit = () => {
      if (!st.closing || st.commit) return;
      window.clearTimeout(st.timer);
      React.startTransition(() => {
        st.commit = true;
        closeRef.current?.click();
        st.commit = false;
      });
      // The parent refused to close it: bring it back
      st.guard = window.setTimeout(() => {
        if (nodeRef.current?.dataset.state === "open") restore();
      }, 3000);
    };
    a.onfinish = commit;
    st.timer = window.setTimeout(commit, ms + 300);
    return true;
  }, [st, nodeRef, overlayRef, closeRef, restore]);
  React.useEffect(() => () => {
    window.clearTimeout(st.timer);
    window.clearTimeout(st.guard);
  }, [st]);
  // A reopen: Radix flips back to open after the close was committed; drop the fills so the CSS entrance shows
  React.useEffect(() => {
    if (!node) return;
    const mo = new MutationObserver(() => {
      if (st.closing && node.getAttribute("data-state") === "open") restore();
    });
    mo.observe(node, { attributes: true, attributeFilter: ["data-state"] });
    return () => mo.disconnect();
  }, [node, st, restore]);
  return begin;
};

/*
 * The close button and the phone grab handle sit in a zero-height sticky bar at the top of the content, so they stay
 * in view (and inside the safe area) while a long dialog scrolls. The bar is pulled out to the content's edges and
 * cancels the layout gap after it, so it never shifts the dialog's own layout. It comes last in the DOM (so opening
 * focuses the dialog's first control, not Close, as before) and is moved to the top with `order: -1`.
 * Shared by DialogContent and SheetContent.
 */
// eslint-disable-next-line react-refresh/only-export-components
export const useModalChrome = <T extends HTMLElement>(
  ref: React.ForwardedRef<T>,
  swipeToClose: boolean,
  hideClose = false,
  swipeHandoff = false,
  swipeRight = false,
  closeFirst?: DialogContentProps["closeFirst"],
) => {
  const overlayRef = React.useRef<HTMLDivElement>(null);
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const barRef = React.useRef<HTMLDivElement>(null);
  const swipeRef = useSwipeToDismiss<T>({
    onDismiss: () => closeRef.current?.click(),
    enabled: swipeToClose || swipeRight,
    down: swipeToClose,
    right: swipeRight,
    backdrop: () => overlayRef.current,
    handoff: swipeHandoff,
  });
  const nodeRef = React.useRef<T | null>(null);
  const [node, setNode] = React.useState<T | null>(null);
  const begin = useCloseFirst(closeFirst, nodeRef as React.MutableRefObject<HTMLElement | null>, overlayRef, closeRef, node);
  const contentRef = React.useMemo(() => mergeRefs<T>(ref, swipeRef, nodeRef, setNode), [ref, swipeRef]);
  /*
   * Phones: an open dialog or sheet is a history entry (utils/overlayHistory), so the system Back (Safari's edge swipe,
   * Android Back) closes it. It counts as open while Radix says data-state="open": the entry is let go the moment the
   * close starts (X, tap outside, Escape, swipe), not when the exit animation ends, and taken again if it reopens.
   */
  React.useEffect(() => {
    if (!node || node.hasAttribute("data-route-owned")) return; // a sheet that is its own route entry (Teams: #stats/teams?p=)
    let release: (() => void) | null = null;
    const sync = () => {
      const open = node.getAttribute("data-state") !== "closed";
      if (open && !release) release = pushOverlay(() => closeRef.current?.click());
      else if (!open && release) {
        release();
        release = null;
      }
    };
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(node, { attributes: true, attributeFilter: ["data-state"] });
    return () => {
      mo.disconnect();
      release?.();
    };
  }, [node]);
  React.useLayoutEffect(() => {
    const bar = barRef.current;
    const box = bar?.parentElement;
    if (!bar || !box) return;
    const cs = getComputedStyle(box);
    const gap = parseFloat(cs.rowGap) || 0;
    bar.style.margin = `-${cs.paddingTop} -${cs.paddingRight} ${gap ? -gap : 0}px -${cs.paddingLeft}`;
    // A plain block box (side and bottom sheets): the zero-height bar's negative margin would pull the title up under
    // the grab handle. Give the bar the padding's own height instead, with at least the handle's 28 px, so the handle
    // has its own strip above the content.
    if (cs.display === 'block' && swipeToClose && window.matchMedia('(pointer: coarse), (max-width: 640px)').matches) {
      let pt = parseFloat(cs.paddingTop) || 0;
      if (pt < 28) {
        box.style.paddingTop = '28px';
        pt = 28;
      }
      bar.style.height = `${pt}px`;
      bar.style.margin = `-${pt}px -${cs.paddingRight} 0 -${cs.paddingLeft}`;
    }
  });
  const bar = (
    <div ref={barRef} className="dlg-bar">
      {swipeToClose && (
        <div className="dlg-grab" data-swipe-handle aria-hidden="true">
          <span />
        </div>
      )}
      <DialogPrimitive.Close
        ref={closeRef}
        className="dlg-x"
        hidden={hideClose}
        onClick={closeFirst ? (e) => begin() && e.preventDefault() : undefined}
      >
        <X className="h-5 w-5" aria-hidden="true" />
        <span className="sr-only">Close</span>
      </DialogPrimitive.Close>
    </div>
  );
  return { overlayRef, contentRef, nodeRef, bar, begin };
};

const DialogContent = React.forwardRef<React.ElementRef<typeof DialogPrimitive.Content>, DialogContentProps>(
  ({ className, children, swipeToClose = true, hideClose = false, swipeHandoff = false, overlayClassName, phoneSheet = false, swipeRight = false, closeFirst, onEscapeKeyDown, onInteractOutside, ...props }, ref) => {
    const { overlayRef, contentRef, bar, begin } = useModalChrome(ref, swipeToClose, hideClose, swipeHandoff, swipeRight, closeFirst);
    return (
      <DialogPortal>
        <DialogOverlay ref={overlayRef} className={overlayClassName} />
        <DialogPrimitive.Content
          ref={contentRef}
          className={cn(
            // Motion: .dlg-anim in index.css (spring rise on open, quicker fade-and-drop on close; a slide-up on phones)
            "dlg dlg-anim fixed left-[50%] top-[50%] z-50 grid w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background p-6 shadow-lg sm:rounded-lg",
            className,
            phoneSheet && "dlg--psheet",
          )}
          {...props}
          onEscapeKeyDown={
            closeFirst
              ? (e) => {
                  onEscapeKeyDown?.(e);
                  if (!e.defaultPrevented && begin()) e.preventDefault();
                }
              : onEscapeKeyDown
          }
          onInteractOutside={
            closeFirst
              ? (e) => {
                  onInteractOutside?.(e);
                  if (!e.defaultPrevented && begin()) e.preventDefault();
                }
              : onInteractOutside
          }
        >
          {children}
          {bar}
        </DialogPrimitive.Content>
      </DialogPortal>
    );
  },
);
DialogContent.displayName = DialogPrimitive.Content.displayName;

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col space-y-1.5 text-center sm:text-left", className)} {...props} />
);
DialogHeader.displayName = "DialogHeader";

const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2", className)} {...props} />
);
DialogFooter.displayName = "DialogFooter";

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-lg font-semibold leading-none tracking-tight", className)}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description ref={ref} className={cn("text-sm text-muted-foreground", className)} {...props} />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
