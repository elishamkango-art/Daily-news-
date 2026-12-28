import { useEffect } from "react";

export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title === "Daily Briefing" ? "Daily News Malawi" : `${title} · Daily News Malawi`;
  }, [title]);
}
