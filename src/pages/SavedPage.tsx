import { Bookmark } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArticleCard } from "../components/ArticleCard";
import { PageHeader } from "../components/PageHeader";
import { SearchBar } from "../components/SearchBar";
import { EmptyState } from "../components/States";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useSavedArticles } from "../hooks/useSavedArticles";

export function SavedPage() {
  useDocumentTitle("Saved Articles");
  const { saved, isSaved, toggle } = useSavedArticles();
  const [query, setQuery] = useState("");

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? saved.filter((a) => a.title.toLowerCase().includes(needle)) : saved;
  }, [saved, query]);

  return (
    <div className="space-y-4">
      <PageHeader title="Saved Articles" subtitle="Kept on this device, even when you're offline." />
      {saved.length > 0 ? <SearchBar value={query} onChange={setQuery} placeholder="Search saved headlines" /> : null}

      {saved.length === 0 ? (
        <EmptyState
          title="Nothing saved yet"
          message="Tap the Save button on any story to keep it here for later."
          action={
            <Link to="/" className="inline-flex items-center gap-2 rounded-full bg-brand-700 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800">
              <Bookmark size={16} aria-hidden="true" /> Browse today's news
            </Link>
          }
        />
      ) : visible.length === 0 ? (
        <EmptyState title="No matching saved stories" message={`None of your saved stories match "${query.trim()}".`} />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {visible.map((article) => (
            <li key={article.id} className="contents">
              <ArticleCard article={article} saved={isSaved(article.id)} onToggleSave={toggle} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
