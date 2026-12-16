import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import Index from "./pages/Index";
import NotFound from "./pages/NotFound";

// Nothing in the app uses react-query or the Radix toast hook (toasts are sonner's), so neither provider is mounted: ~35 KB
// less in the entry bundle. The app routes by location.hash (hashRoute.ts); the one real path is the site root, so a
// router and a head manager (~100 KB minified) are not needed: any other path under the base is the 404.
const base = import.meta.env.BASE_URL.replace(/\/$/, "");
const onRoot = () => {
  const path = window.location.pathname;
  const rest = base && path.startsWith(base) ? path.slice(base.length) : path;
  return rest === "" || rest === "/";
};

const App = () => (
  <TooltipProvider>
    <Sonner />
    {onRoot() ? <Index /> : <NotFound />}
  </TooltipProvider>
);

export default App;
