import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';
import reduceMotion from './postcss-reduce-motion.js';
import hoverOnly from './postcss-hover-only.js';

// hoverOnly (UX audit 2.1) wraps plain :hover rules in @media (hover: hover)
// reduceMotion runs last so it also sees Tailwind's motion-reduce / motion-safe output
export default {
  plugins: [tailwindcss(), autoprefixer(), hoverOnly(), reduceMotion()],
};
