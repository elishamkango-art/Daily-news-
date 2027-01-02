import { Bookmark, House, MapPin, Newspaper, Settings, WifiOff } from "lucide-react";
import { useEffect } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useOnlineStatus } from "../hooks/useOnlineStatus";
import { NEWS_PAGES } from "../utils/categories";

function ScrollToTop() {
  const { pathname } = useLocation();
  // Braces matter: newer Chrome makes scrollTo return a Promise, which React would try to call as a cleanup.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

const chipClass = ({ isActive }: { isActive: boolean }) =>
  `whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${
    isActive ? "bg-white text-brand-800" : "text-brand-50 hover:bg-white/15"
  }`;

const bottomClass = ({ isActive }: { isActive: boolean }) =>
  `flex flex-1 flex-col items-center gap-0.5 py-2 text-xs font-medium ${isActive ? "text-brand-700" : "text-slate-600"}`;

export function Layout() {
  const online = useOnlineStatus();

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only z-50 rounded bg-white px-3 py-2 text-brand-800 focus:not-sr-only focus:absolute focus:left-2 focus:top-2"
      >
        Skip to content
      </a>
      <ScrollToTop />

      <header className="sticky top-0 z-30 bg-brand-700 text-white shadow-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 pb-1 pt-3">
          <NavLink to="/" className="flex items-center gap-2.5" aria-label="Daily News Malawi - home">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-brand-700" aria-hidden="true">
              <Newspaper size={20} />
            </span>
            <span className="text-sm font-extrabold uppercase leading-tight tracking-wide">
              Daily News
              <br />
              <span className="font-semibold text-brand-200">Malawi</span>
            </span>
          </NavLink>
          <nav aria-label="Account" className="hidden items-center gap-1 md:flex">
            <NavLink to="/saved" className={chipClass}>
              Saved
            </NavLink>
            <NavLink to="/settings" className={chipClass}>
              Settings
            </NavLink>
          </nav>
        </div>
        <nav aria-label="News categories" className="mx-auto max-w-5xl overflow-x-auto px-3 pb-3 pt-2 [scrollbar-width:none]">
          <ul className="flex gap-1.5">
            {NEWS_PAGES.map((page) => (
              <li key={page.path}>
                <NavLink to={page.path} end className={chipClass}>
                  {page.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      {!online ? (
        <div role="status" className="flex items-center justify-center gap-2 bg-amber-100 px-4 py-2 text-sm text-amber-900">
          <WifiOff size={16} aria-hidden="true" /> You're offline. You can still use the app, but new stories can't load.
        </div>
      ) : null}

      <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 pb-28 pt-5 md:pb-10">
        <Outlet />
      </main>

      <nav aria-label="Main" className="pb-safe fixed inset-x-0 bottom-0 z-30 flex border-t border-slate-200 bg-white md:hidden">
        <NavLink to="/" end className={bottomClass}>
          <House size={22} aria-hidden="true" /> Home
        </NavLink>
        <NavLink to="/malawi" className={bottomClass}>
          <MapPin size={22} aria-hidden="true" /> Malawi
        </NavLink>
        <NavLink to="/saved" className={bottomClass}>
          <Bookmark size={22} aria-hidden="true" /> Saved
        </NavLink>
        <NavLink to="/settings" className={bottomClass}>
          <Settings size={22} aria-hidden="true" /> Settings
        </NavLink>
      </nav>
    </div>
  );
}
