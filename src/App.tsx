import { Link, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { SetupNotice } from "./components/SetupNotice";
import { EmptyState } from "./components/States";
import { envProblems } from "./lib/supabaseClient";
import { CategoryPage } from "./pages/CategoryPage";
import { HomePage } from "./pages/HomePage";
import { SavedPage } from "./pages/SavedPage";
import { SettingsPage } from "./pages/SettingsPage";
import { NEWS_PAGES } from "./utils/categories";

function NotFound() {
  return (
    <EmptyState
      title="Page not found"
      message="That page doesn't exist."
      action={
        <Link to="/" className="rounded-full bg-brand-700 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800">
          Go to today's briefing
        </Link>
      }
    />
  );
}

export default function App() {
  if (envProblems.length > 0) return <SetupNotice problems={envProblems} />;

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        {NEWS_PAGES.filter((page) => page.path !== "/").map((page) => (
          <Route key={page.path} path={page.path} element={<CategoryPage key={page.path} page={page} />} />
        ))}
        <Route path="/saved" element={<SavedPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
