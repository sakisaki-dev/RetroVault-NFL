/*
 * Hover only where a pointer can hover (UX audit 2.1). On iOS a tap leaves :hover stuck on the element until the next
 * tap elsewhere, so every plain `:hover` rule is wrapped in `@media (hover: hover)`. Tailwind's own `hover:` utilities
 * are covered by `future.hoverOnlyWhenSupported`; this plugin covers the hand-written CSS, new rules included.
 *
 *   .a:hover { X }                  becomes   @media (hover: hover) { .a:hover { X } }
 *   .a:hover, .b { X }              is split: the :hover selectors go in the media query, the rest stay put
 *   already inside a (hover: …) or (any-hover: …) media query, or inside @keyframes   left alone
 *   a comment containing `no-hover-wrap` as the rule's first child, or right before it   opt out
 *
 * The media query is inserted right after the original rule (or in its place), so the source order against `:active`
 * and other rules is unchanged; @media adds no specificity.
 * Runs after Tailwind and autoprefixer, before reduce-motion (which then twins any rules inside as usual).
 */
const HOVER = /:hover(?![\w-])/;
// :not(:hover) must keep applying on touch screens, so only positive :hover counts
const hasHover = (sel) => HOVER.test(sel.replace(/:not\([^()]*:hover[^()]*\)/g, ''));
const OPT_OUT = /no-hover-wrap/;
const HOVER_MQ = /\((any-)?hover\s*:/i;

const skip = (rule) => {
  let p = rule.parent;
  while (p && p.type !== 'root') {
    if (p.type === 'atrule') {
      if (/keyframes$/i.test(p.name)) return true;
      if (p.name === 'media' && HOVER_MQ.test(p.params)) return true;
    }
    p = p.parent;
  }
  const prev = rule.prev();
  if (prev && prev.type === 'comment' && OPT_OUT.test(prev.text)) return true;
  const first = rule.first;
  if (first && first.type === 'comment' && OPT_OUT.test(first.text)) return true;
  return false;
};

const plugin = () => ({
  postcssPlugin: 'rv-hover-only',
  Once(root, { AtRule }) {
    const rules = [];
    root.walkRules((rule) => {
      if (rule.selectors.some(hasHover) && !skip(rule)) rules.push(rule);
    });
    for (const rule of rules) {
      const hov = rule.selectors.filter(hasHover);
      const rest = rule.selectors.filter((s) => !hasHover(s));
      const mq = new AtRule({ name: 'media', params: '(hover: hover)' });
      const hoverRule = rule.clone();
      hoverRule.selectors = hov;
      hoverRule.raws.before = '\n';
      mq.append(hoverRule);
      if (rest.length) {
        rule.selectors = rest;
        rule.after(mq);
      } else {
        rule.replaceWith(mq);
      }
    }
  },
});
plugin.postcss = true;
export default plugin;
