import {
  Briefcase,
  Cpu,
  FlaskConical,
  Globe,
  GraduationCap,
  MapPin,
  Newspaper,
  Trophy,
  Earth,
  type LucideIcon,
} from "lucide-react";
import type { ArticleFilter, CategorySlug } from "../types";

export interface PageConfig {
  /** URL path, e.g. /malawi */
  path: string;
  title: string;
  /** short label for the navigation chips */
  label: string;
  description: string;
  icon: LucideIcon;
  filter: ArticleFilter;
  emptyHint: string;
}

/** The 9 news pages. Order = order of the navigation chips. */
export const NEWS_PAGES: PageConfig[] = [
  {
    path: "/",
    title: "Daily Briefing",
    label: "Briefing",
    description: "The latest stories from every category.",
    icon: Newspaper,
    filter: { type: "all" },
    emptyHint: "The first collection runs at 06:00 Malawi time each day.",
  },
  {
    path: "/malawi",
    title: "Malawi News",
    label: "Malawi",
    description: "Stories from Malawian news outlets and about Malawi.",
    icon: MapPin,
    filter: { type: "region", region: "malawi" },
    emptyHint: "No Malawi stories have been collected yet.",
  },
  {
    path: "/africa",
    title: "Africa News",
    label: "Africa",
    description: "News from across the African continent.",
    icon: Earth,
    filter: { type: "region", region: "africa" },
    emptyHint: "No African stories have been collected yet.",
  },
  {
    path: "/world",
    title: "World News",
    label: "World",
    description: "International headlines.",
    icon: Globe,
    filter: { type: "region", region: "world" },
    emptyHint: "No international stories have been collected yet.",
  },
  {
    path: "/tech",
    title: "Technology and AI",
    label: "Tech & AI",
    description: "Technology, software and artificial intelligence.",
    icon: Cpu,
    filter: { type: "category", slug: "tech" },
    emptyHint: "No technology stories have been collected yet.",
  },
  {
    path: "/education",
    title: "Education",
    label: "Education",
    description: "Schools, universities and learning.",
    icon: GraduationCap,
    filter: { type: "category", slug: "education" },
    emptyHint: "No education stories have been collected yet.",
  },
  {
    path: "/business",
    title: "Business and Economics",
    label: "Business",
    description: "Markets, trade and the economy.",
    icon: Briefcase,
    filter: { type: "category", slug: "business" },
    emptyHint: "No business stories have been collected yet.",
  },
  {
    path: "/sports",
    title: "Sports",
    label: "Sports",
    description: "Football and other sports.",
    icon: Trophy,
    filter: { type: "category", slug: "sports" },
    emptyHint: "No sports stories have been collected yet.",
  },
  {
    path: "/science",
    title: "Science and Innovation",
    label: "Science",
    description: "Discoveries, research and innovation.",
    icon: FlaskConical,
    filter: { type: "category", slug: "science" },
    emptyHint: "No science stories have been collected yet.",
  },
];

/** Labels used in the settings page and badges. */
export const CATEGORY_LABELS: Record<CategorySlug, string> = {
  malawi: "Malawi News",
  africa: "African News",
  international: "International News",
  tech: "Technology and AI",
  education: "Education",
  business: "Business and Economics",
  sports: "Sports",
  science: "Science and Innovation",
};

/** Order of sections on the Daily Briefing page. Malawi first. */
export const BRIEFING_ORDER: CategorySlug[] = [
  "malawi",
  "africa",
  "international",
  "tech",
  "business",
  "education",
  "sports",
  "science",
];

/** The page that a Daily Briefing section's "See all" link should open. */
export function pathForSection(slug: CategorySlug): string {
  if (slug === "malawi" || slug === "africa") return `/${slug}`;
  if (slug === "international") return "/world";
  return NEWS_PAGES.find((p) => p.filter.type === "category" && p.filter.slug === slug)?.path ?? "/";
}

export function pageForPath(path: string): PageConfig | undefined {
  return NEWS_PAGES.find((p) => p.path === path);
}
