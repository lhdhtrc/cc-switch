import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { providersApi } from "@/lib/api";
import { cn } from "@/lib/utils";

interface CodexAggregationPageProps {
  onApply: () => void;
  onEditProvider?: (provider: { id: string; name: string }) => void;
}

const DEFAULT_WEIGHT = 100;

/**
 * Codex 多中转聚合页面（独立于单供应商模式）
 *
 * - 聚合模式开关（两种模式互斥：单供应商 / 聚合）；
 * - 选择参与聚合的供应商，可拉取/查看各供应商模型列表（可折叠）；
 * - 聚合模型视图：合并展示所有参与供应商的模型（可折叠），同名模型可指定来源中转；
 * - 应用后把合并目录写入 Codex live 配置，代理按模型路由到对应中转。
 */
export function CodexAggregationPage({
  onApply,
  onEditProvider,
}: CodexAggregationPageProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [fetchingId, setFetchingId] = useState<string | null>(null);
  const [fetchedModels, setFetchedModels] = useState<Record<string, string[]>>(
    {},
  );
  // 各供应商模型列表折叠状态（默认展开）
  const [collapsedProviders, setCollapsedProviders] = useState<
    Record<string, boolean>
  >({});
  const [weightDrafts, setWeightDrafts] = useState<Record<string, string>>({});
  // 聚合模型区折叠状态（默认展开）
  const [mergedCollapsed, setMergedCollapsed] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const { data } = useQuery({
    queryKey: ["codex", "aggregation"],
    queryFn: () => providersApi.getCodexAggregationConfig(),
  });

  const enabledProviders = useMemo(
    () =>
      (data?.providers ?? [])
        .filter((p) => p.enabled)
        .sort(
          (a, b) => (b.weight ?? DEFAULT_WEIGHT) - (a.weight ?? DEFAULT_WEIGHT),
        ),
    [data],
  );

  const providerRows = useMemo(() => {
    const rows = [...(data?.providers ?? [])];
    rows.sort(
      (a, b) =>
        Number(b.enabled) - Number(a.enabled) ||
        (b.weight ?? DEFAULT_WEIGHT) - (a.weight ?? DEFAULT_WEIGHT) ||
        a.name.localeCompare(b.name),
    );
    return rows;
  }, [data]);

  // 合并模型视图：model -> 拥有该模型的供应商列表
  const allMerged = useMemo(() => {
    const map = new Map<string, { model: string; owners: string[] }>();
    for (const p of enabledProviders) {
      for (const m of p.models) {
        if (m.hidden) continue;
        const id = m.id;
        const entry = map.get(id) ?? { model: id, owners: [] };
        entry.owners.push(p.id);
        map.set(id, entry);
      }
    }
    return [...map.values()];
  }, [enabledProviders]);

  const merged = useMemo(() => {
    if (!searchQuery.trim()) return allMerged;
    const q = searchQuery.toLowerCase().trim();
    return allMerged.filter((item) => item.model.toLowerCase().includes(q));
  }, [allMerged, searchQuery]);

  const providerName = (id: string) =>
    data?.providers.find((p) => p.id === id)?.name ?? id;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["codex", "aggregation"] });
    // Provider edit opens from the providers cache, so keep it in sync with
    // aggregation visibility changes (hidden flags live in provider catalogs).
    queryClient.invalidateQueries({ queryKey: ["providers", "codex"] });
  };

  const toggleProvider = async (id: string, enabled: boolean) => {
    try {
      await providersApi.setCodexAggregationProvider(id, enabled);
      if (!enabled) {
        setWeightDrafts((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }
      refresh();
    } catch (e) {
      toast.error(String(e));
    }
  };

  const commitWeight = async (id: string, raw: string, current: number) => {
    const next = Number(raw);
    if (!Number.isInteger(next) || next <= 0) {
      toast.error(
        t("aggregation.invalidWeight", {
          defaultValue: "权重必须是大于 0 的整数",
        }),
      );
      setWeightDrafts((prev) => ({ ...prev, [id]: String(current) }));
      return;
    }
    try {
      await providersApi.setCodexAggregationProviderWeight(id, next);
      setWeightDrafts((prev) => ({ ...prev, [id]: String(next) }));
      toast.success(
        t("aggregation.weightSet", {
          defaultValue: "权重已设为 {{weight}}",
          weight: next,
        }),
      );
      refresh();
    } catch (e) {
      toast.error(String(e));
    }
  };

  const toggleProviderCollapsed = (id: string, open: boolean) => {
    setCollapsedProviders((prev) => ({ ...prev, [id]: !open }));
  };

  const toggleHidden = async (
    providerId: string,
    model: string,
    hidden: boolean,
  ) => {
    try {
      await providersApi.setCodexAggregationModelHidden(
        providerId,
        model,
        hidden,
      );
      refresh();
    } catch (e) {
      toast.error(String(e));
    }
  };

  const setDefaultModel = async (model: string | null) => {
    try {
      await providersApi.setCodexAggregationDefaultModel(model);
      toast.success(
        model
          ? t("aggregation.defaultModelSet", {
              defaultValue: "默认模型已设为 {{model}}",
              model,
            })
          : t("aggregation.defaultModelCleared", {
              defaultValue: "已清除默认模型，回退聚合目录默认模型",
            }),
      );
      refresh();
    } catch (e) {
      toast.error(String(e));
    }
  };

  const setBinding = async (model: string, providerId: string | null) => {
    try {
      await providersApi.setCodexAggregationBinding(model, providerId);
      refresh();
    } catch (e) {
      toast.error(String(e));
    }
  };

  const fetchModels = async (id: string) => {
    setFetchingId(id);
    try {
      const models = await providersApi.fetchCodexAggregationModels(id);
      setFetchedModels((prev) => ({ ...prev, [id]: models }));
      toast.success(
        t("aggregation.fetched", {
          defaultValue: "已拉取并保存 {{count}} 个模型",
          count: models.length,
        }),
      );
      // 拉取结果已写入供应商 modelCatalog，刷新让模型渲染出来
      refresh();
    } catch (e) {
      toast.error(String(e));
    } finally {
      setFetchingId(null);
    }
  };

  const noModelsHint = t("aggregation.noModels", {
    defaultValue: "暂无模型（可在供应商编辑中配置，或点击下方拉取）",
  });

  return (
    <section
      aria-label={t("aggregation.weightedTab", { defaultValue: "加权聚合" })}
      className="flex w-full min-w-0 flex-col gap-4 pb-6"
    >
      <div className="rounded-md border px-4 py-2 text-xs text-muted-foreground">
        {data?.enabled
          ? t("aggregation.modeHintOn", {
              defaultValue:
                "当前为聚合模式：代理接管全部 Codex 内容，模型目录为合并目录，请求按模型路由到对应中转；默认模型与子 agent 配置由聚合合成骨架统一提供（spawn_agent 选择器跟随会话默认模型）。切换模式即写入 Codex 配置。",
            })
          : t("aggregation.modeHintOff", {
              defaultValue:
                "当前为单供应商模式：仅使用活跃供应商的模型目录（仍经本地代理做 Chat 转换分流）。切换模式即写入 Codex 配置。",
            })}
      </div>
      <section className="space-y-2">
        <div className="flex h-8 items-center justify-between gap-3">
          <h2 className="min-w-0 truncate text-sm font-medium leading-8">
            {t("aggregation.providers", {
              defaultValue: "参与聚合的供应商",
            })}
          </h2>
          <Button size="regular" className="h-8 shrink-0" onClick={onApply}>
            {t("aggregation.apply", { defaultValue: "应用" })}
          </Button>
        </div>
        <div className="space-y-3">
          {providerRows.map((p) => {
            const collapsed = collapsedProviders[p.id] ?? false;
            return (
              <div key={p.id} className="rounded-md border">
                <div className="flex items-center justify-between gap-3 px-3 py-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-medium" title={p.name}>
                      {p.name}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-xs text-muted-foreground">
                      {p.models.length}{" "}
                      {t("aggregation.modelCount", { defaultValue: "个模型" })}
                    </span>
                    <label className="text-xs text-muted-foreground">
                      {t("aggregation.weight", { defaultValue: "权重" })}
                    </label>
                    <Input
                      type="number"
                      min={1}
                      max={9999}
                      disabled={!p.enabled}
                      className="h-7 w-20 px-2 text-xs"
                      value={
                        weightDrafts[p.id] ?? String(p.weight ?? DEFAULT_WEIGHT)
                      }
                      onChange={(e) =>
                        setWeightDrafts((prev) => ({
                          ...prev,
                          [p.id]: e.target.value,
                        }))
                      }
                      onBlur={(e) =>
                        commitWeight(
                          p.id,
                          e.target.value,
                          p.weight ?? DEFAULT_WEIGHT,
                        )
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.currentTarget.blur();
                        }
                      }}
                    />
                    <Switch
                      checked={p.enabled}
                      onCheckedChange={(v) => toggleProvider(p.id, v)}
                    />
                    {onEditProvider && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() =>
                          onEditProvider({ id: p.id, name: p.name })
                        }
                        title={t("common.edit", { defaultValue: "编辑" })}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    <Collapsible
                      open={!collapsed}
                      onOpenChange={(open) =>
                        toggleProviderCollapsed(p.id, open)
                      }
                    >
                      <CollapsibleTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          aria-label={
                            collapsed
                              ? t("aggregation.expand", {
                                  defaultValue: "展开",
                                })
                              : t("aggregation.collapse", {
                                  defaultValue: "折叠",
                                })
                          }
                        >
                          {collapsed ? (
                            <ChevronRight className="h-4 w-4" />
                          ) : (
                            <ChevronDown className="h-4 w-4" />
                          )}
                        </Button>
                      </CollapsibleTrigger>
                    </Collapsible>
                  </div>
                </div>
                <Collapsible
                  open={!collapsed}
                  onOpenChange={(open) => toggleProviderCollapsed(p.id, open)}
                >
                  <CollapsibleContent>
                    <div className="border-t border-border/50 px-3.5 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {p.models.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => toggleHidden(p.id, m.id, !m.hidden)}
                            className={cn(
                              "group inline-flex items-center gap-1.5 rounded border px-2 py-1 text-xs transition-all",
                              m.hidden
                                ? "border-dashed border-border/50 bg-subtle/30 text-fg-3 opacity-60 line-through"
                                : "border-border/70 bg-surface text-fg-1 hover:border-border-strong hover:bg-subtle/60 shadow-sm",
                            )}
                            title={
                              m.hidden
                                ? t("aggregation.hidden", {
                                    defaultValue: "已隐藏（点击显示）",
                                  })
                                : t("aggregation.visible", {
                                    defaultValue: "显示中（点击隐藏）",
                                  })
                            }
                          >
                            <span className="font-mono text-[11px]">
                              {m.id}
                            </span>
                            <span
                              className={cn(
                                "h-1.5 w-1.5 rounded-full transition-colors",
                                m.hidden ? "bg-fg-3/40" : "bg-success",
                              )}
                            />
                          </button>
                        ))}
                      </div>
                      {p.models.length === 0 && (
                        <span className="text-xs text-muted-foreground">
                          {noModelsHint}
                        </span>
                      )}
                      <div className="mt-3 flex items-center gap-2 pt-2 border-t border-border/30">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          onClick={() => fetchModels(p.id)}
                          disabled={fetchingId === p.id}
                        >
                          {fetchingId === p.id
                            ? t("aggregation.fetching", {
                                defaultValue: "拉取中...",
                              })
                            : t("aggregation.fetch", {
                                defaultValue: "拉取模型列表",
                              })}
                        </Button>
                        {fetchedModels[p.id] && (
                          <span className="text-xs text-muted-foreground">
                            {t("aggregation.fetchedCount", {
                              defaultValue: "远端 {{count}} 个",
                              count: fetchedModels[p.id].length,
                            })}
                          </span>
                        )}
                      </div>
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              </div>
            );
          })}
          {(data?.providers.length ?? 0) === 0 && (
            <p className="text-sm text-muted-foreground">
              {t("aggregation.empty", {
                defaultValue: "尚未添加 Codex 供应商",
              })}
            </p>
          )}
        </div>
      </section>

      <section className="border-t border-border/50 pt-4">
        <Collapsible
          open={!mergedCollapsed}
          onOpenChange={(open) => setMergedCollapsed(!open)}
        >
          <div className="flex items-center justify-between gap-3 pb-3">
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="group flex cursor-pointer select-none items-center gap-2 text-left hover:opacity-80 transition-opacity"
              >
                {mergedCollapsed ? (
                  <ChevronRight className="h-4 w-4 text-fg-3 group-hover:text-fg-1 transition-colors" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-fg-3 group-hover:text-fg-1 transition-colors" />
                )}
                <span className="text-sm font-semibold text-fg-1">
                  {t("aggregation.merged", { defaultValue: "聚合模型" })}
                </span>
                <span className="rounded-full bg-subtle px-2 py-0.5 font-mono text-xs text-fg-3">
                  {searchQuery.trim()
                    ? `${merged.length}/${allMerged.length}`
                    : allMerged.length}
                </span>
              </button>
            </CollapsibleTrigger>
            <div className="flex items-center gap-2">
              <Input
                type="text"
                placeholder={t("common.filterModels", {
                  defaultValue: "搜索模型...",
                })}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-7 w-48 px-2 text-xs"
              />
            </div>
          </div>
          <CollapsibleContent>
            <div className="space-y-3 pb-4">
              {data?.defaultModel && (
                <div className="flex items-center justify-between rounded-lg border border-direct/30 bg-direct-soft px-3 py-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-direct text-white text-[10px] font-bold">
                      ★
                    </span>
                    <span className="text-fg-2 shrink-0">
                      {t("aggregation.sessionDefault")}
                    </span>
                    <code className="font-mono font-semibold text-fg-1 truncate">
                      {data.defaultModel}
                    </code>
                  </div>
                  <Button
                    variant="ghost"
                    size="compact"
                    className="h-6 text-xs text-fg-3 hover:text-fg-1 shrink-0"
                    onClick={() => setDefaultModel(null)}
                  >
                    {t("aggregation.clearDefault", {
                      defaultValue: "清除默认",
                    })}
                  </Button>
                </div>
              )}
              <div className="overflow-x-auto">
                {merged.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {t("aggregation.mergedEmpty", {
                      defaultValue:
                        "开启聚合模式并启用至少一个供应商后，这里会显示合并的模型列表。",
                    })}
                  </p>
                ) : (
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border/60 text-left text-xs font-medium text-fg-3">
                        <th className="w-1/2 py-2 pr-4 font-medium">
                          {t("aggregation.colModel", { defaultValue: "模型" })}
                        </th>
                        <th className="py-2 font-medium">
                          {t("aggregation.colSource", { defaultValue: "来源" })}
                        </th>
                        <th className="py-2 pl-4 text-right font-medium">
                          {t("aggregation.colDefault", {
                            defaultValue: "默认",
                          })}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {merged.map(({ model, owners }) => (
                        <tr
                          key={model}
                          className="transition-colors hover:bg-subtle/30"
                        >
                          <td className="py-2 pr-4 align-top">
                            <div className="flex flex-wrap items-center gap-2">
                              <code className="rounded bg-subtle/60 px-1.5 py-0.5 font-mono text-[13px] text-fg-1">
                                {model}
                              </code>
                              {owners.length > 1 && (
                                <span className="rounded border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                                  {t("aggregation.duplicate", {
                                    defaultValue: "多中转同名",
                                  })}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2 align-top">
                            {owners.length > 1 ? (
                              <Select
                                value={data?.bindings[model] ?? "auto"}
                                onValueChange={(v) =>
                                  setBinding(model, v === "auto" ? null : v)
                                }
                              >
                                <SelectTrigger
                                  aria-label={`${model} · ${t("aggregation.colSource", { defaultValue: "来源" })}`}
                                  className="h-7 w-40 text-xs"
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="auto">
                                    {t("aggregation.bindingAuto", {
                                      defaultValue: "自动",
                                    })}
                                  </SelectItem>
                                  {owners.map((id) => (
                                    <SelectItem key={id} value={id}>
                                      {providerName(id)}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {owners.map((id) => (
                                  <span
                                    key={id}
                                    className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground"
                                  >
                                    {providerName(id)}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="py-2 pl-4 align-top">
                            <div className="flex justify-end">
                              <Switch
                                checked={data?.defaultModel === model}
                                onCheckedChange={(v) =>
                                  setDefaultModel(v ? model : null)
                                }
                                aria-label={t("aggregation.setDefault", {
                                  defaultValue: "设为默认模型",
                                })}
                              />
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </CollapsibleContent>
        </Collapsible>
      </section>
    </section>
  );
}
