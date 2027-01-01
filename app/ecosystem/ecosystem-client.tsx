"use client";

import { useMemo, useState } from "react";
import { useLang, useT } from "../../lib/i18n";
import { AppHeader } from "../_components/app-header";

export interface EcosystemCategory {
  id: string;
  name: string;
  nameZh?: string;
  description?: string;
  descriptionZh?: string;
}

export interface EcosystemItem {
  id: string;
  name: string;
  nameZh?: string;
  category: string;
  description?: string;
  descriptionZh?: string;
  url: string;
  tags?: string[];
  chains?: string[];
}

export interface EcosystemData {
  updatedAt?: string;
  categories: EcosystemCategory[];
  items: EcosystemItem[];
}

function formatHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function ExternalLinkIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden className={className}>
      <path
        d="M6.5 3.5H3.75A1.25 1.25 0 0 0 2.5 4.75v7.5A1.25 1.25 0 0 0 3.75 13.5h7.5a1.25 1.25 0 0 0 1.25-1.25V9.5M9.5 2.5h4v4M13.5 2.5 7 9"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SearchIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden className={className}>
      <circle
        cx="7.25"
        cy="7.25"
        r="4.75"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="m10.75 10.75 2.75 2.75"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function EcosystemClient({ data }: { data: EcosystemData }) {
  const t = useT();
  const lang = useLang();

  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [selectedChain, setSelectedChain] = useState<string>("all");

  const chains = useMemo(() => {
    const set = new Set<string>();
    for (const item of data.items) {
      for (const chain of item.chains ?? []) {
        if (chain.trim()) set.add(chain.trim());
      }
    }
    return Array.from(set);
  }, [data]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of data.items) {
      counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    }
    return counts;
  }, [data]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.items.filter((item) => {
      if (selectedCategory !== "all" && item.category !== selectedCategory) {
        return false;
      }
      if (
        selectedChain !== "all" &&
        !(item.chains ?? []).some((c) => c.trim() === selectedChain)
      ) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        item.name,
        item.nameZh ?? "",
        item.description ?? "",
        item.descriptionZh ?? "",
        item.url,
        ...(item.tags ?? []),
        ...(item.chains ?? []),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [data, query, selectedCategory, selectedChain]);

  const groupedSections = useMemo(() => {
    const byCategory = new Map<string, EcosystemItem[]>();
    for (const item of filteredItems) {
      const list = byCategory.get(item.category) ?? [];
      list.push(item);
      byCategory.set(item.category, list);
    }

    const sections: Array<{
      category: EcosystemCategory;
      items: EcosystemItem[];
    }> = [];
    const seen = new Set<string>();

    for (const category of data.categories) {
      seen.add(category.id);
      const items = byCategory.get(category.id);
      if (items && items.length > 0) {
        sections.push({ category, items });
      }
    }

    for (const [categoryId, items] of byCategory) {
      if (!seen.has(categoryId) && items.length > 0) {
        sections.push({
          category: {
            id: categoryId,
            name: categoryId,
          },
          items,
        });
      }
    }

    return sections;
  }, [data, filteredItems]);

  const hasActiveFilters =
    query.trim() !== "" || selectedCategory !== "all" || selectedChain !== "all";

  return (
    <div className="min-h-screen bg-background text-foreground">
      <AppHeader subtitle={t("Ecosystem Map", "生态地图")} />

      <main className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6">
        <section className="rise-in ui-hero rounded-2xl bg-accent-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2 text-xs text-accent-50">
                <span className="h-1.5 w-1.5 rounded-full bg-brand-40" />
                {t("Curated Directory · Static JSON", "精选生态目录 · 静态数据维护")}
              </div>
              <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                {t("Ecosystem Map", "生态地图")}
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-accent-50">
                {t(
                  "Explore protocols, analytics tools, yield managers, and incentive platforms across the ecosystem.",
                  "按分类浏览生态内的核心协议、数据分析工具、收益管理与激励平台。",
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-6 rounded-xl border border-accent-10 bg-background/70 px-4 py-3">
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                  {t("Projects", "项目数")}
                </div>
                <div className="mt-0.5 text-lg font-semibold tabular-nums">
                  {data.items.length}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                  {t("Categories", "分类数")}
                </div>
                <div className="mt-0.5 text-lg font-semibold tabular-nums">
                  {data.categories.length}
                </div>
              </div>
              {data.updatedAt && (
                <div>
                  <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                    {t("Updated", "更新日期")}
                  </div>
                  <div className="mt-0.5 text-sm font-medium tabular-nums">
                    {data.updatedAt}
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        <section className="mt-6 rounded-2xl bg-accent-5 p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-md">
              <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-accent-40" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t(
                  "Search projects, tags, or chains…",
                  "搜索项目名称、简介、标签或链…",
                )}
                className="ui-input h-10 w-full rounded-xl border border-accent-20 bg-background pl-10 pr-3.5 text-sm outline-none transition-colors placeholder:text-accent-40"
              />
            </div>
            <div className="flex items-center gap-3 text-xs text-accent-50">
              <span>
                {t(
                  `Showing ${filteredItems.length} of ${data.items.length}`,
                  `显示 ${filteredItems.length} / ${data.items.length} 个项目`,
                )}
              </span>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setSelectedCategory("all");
                    setSelectedChain("all");
                  }}
                  className="text-brand-40 underline-offset-2 hover:underline"
                >
                  {t("Reset", "重置筛选")}
                </button>
              )}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedCategory("all")}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                selectedCategory === "all"
                  ? "bg-brand-40 text-white"
                  : "bg-accent-10 text-accent-50 hover:text-foreground"
              }`}
            >
              {t("All", "全部")} ({data.items.length})
            </button>
            {data.categories.map((cat) => {
              const active = selectedCategory === cat.id;
              const label =
                lang === "zh" && cat.nameZh ? cat.nameZh : cat.name;
              const count = categoryCounts.get(cat.id) ?? 0;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "bg-brand-40 text-white"
                      : "bg-accent-10 text-accent-50 hover:text-foreground"
                  }`}
                >
                  {label} ({count})
                </button>
              );
            })}
          </div>

          {chains.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-accent-10 pt-3">
              <span className="mr-1 text-[11px] font-medium text-accent-50">
                {t("Chain:", "链:")}
              </span>
              <button
                type="button"
                onClick={() => setSelectedChain("all")}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                  selectedChain === "all"
                    ? "bg-brand-10 text-brand-40"
                    : "text-accent-50 hover:bg-accent-10 hover:text-foreground"
                }`}
              >
                {t("All", "全部")}
              </button>
              {chains.map((chain) => {
                const active = selectedChain === chain;
                return (
                  <button
                    key={chain}
                    type="button"
                    onClick={() => setSelectedChain(chain)}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                      active
                        ? "bg-brand-10 text-brand-40"
                        : "text-accent-50 hover:bg-accent-10 hover:text-foreground"
                    }`}
                  >
                    {chain}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {groupedSections.length === 0 ? (
          <section className="mt-6 rounded-2xl border border-dashed border-accent-20 py-14 text-center text-sm text-accent-50">
            {t(
              "No matching ecosystem projects found.",
              "未找到匹配的生态项目。",
            )}
          </section>
        ) : (
          <div className="mt-8 space-y-8">
            {groupedSections.map(({ category, items }) => {
              const categoryName =
                lang === "zh" && category.nameZh
                  ? category.nameZh
                  : category.name;
              const categoryDesc =
                lang === "zh" && category.descriptionZh
                  ? category.descriptionZh
                  : category.description;

              return (
                <section key={category.id}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <h2 className="text-lg font-semibold tracking-tight">
                        {categoryName}
                      </h2>
                      {categoryDesc && (
                        <p className="mt-0.5 text-xs text-accent-50">
                          {categoryDesc}
                        </p>
                      )}
                    </div>
                    <span className="text-xs tabular-nums text-accent-50">
                      {items.length}{" "}
                      {items.length === 1
                        ? t("project", "个项目")
                        : t("projects", "个项目")}
                    </span>
                  </div>

                  <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {items.map((item) => {
                      const itemName =
                        lang === "zh" && item.nameZh ? item.nameZh : item.name;
                      const itemDesc =
                        lang === "zh" && item.descriptionZh
                          ? item.descriptionZh
                          : item.description;

                      return (
                        <a
                          key={item.id}
                          href={item.url}
                          target="_blank"
                          rel="noreferrer"
                          className="ui-card ui-card-interactive group flex flex-col justify-between rounded-2xl p-5"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="text-base font-semibold tracking-tight transition-colors group-hover:text-brand-40">
                                {itemName}
                              </h3>
                              <ExternalLinkIcon className="mt-0.5 h-4 w-4 shrink-0 text-accent-40 transition-colors group-hover:text-brand-40" />
                            </div>

                            <div className="mt-1 font-mono text-[11px] text-accent-40">
                              {formatHost(item.url)}
                            </div>

                            {itemDesc && (
                              <p className="mt-3 text-xs leading-relaxed text-accent-50">
                                {itemDesc}
                              </p>
                            )}
                          </div>

                          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-accent-10 pt-3">
                            <div className="flex flex-wrap gap-1.5">
                              {(item.tags ?? []).map((tag) => (
                                <span
                                  key={tag}
                                  className="rounded-full bg-accent-10 px-2 py-0.5 text-[10px] font-medium text-accent-50"
                                >
                                  {tag}
                                </span>
                              ))}
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {(item.chains ?? []).map((chain) => (
                                <span
                                  key={chain}
                                  className="rounded-full bg-brand-5 px-2 py-0.5 text-[10px] font-medium text-brand-40"
                                >
                                  {chain}
                                </span>
                              ))}
                            </div>
                          </div>
                        </a>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
