"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Loader2,
  Upload,
  BookOpen,
  ListChecks,
  FileText,
  Trash2,
  ChevronDown,
  ChevronRight,
  Pencil,
  GripVertical,
  Archive,
} from "lucide-react";

interface KnowledgePoint {
  id: number;
  title: string;
  content: string;
  materialTitle: string;
  category: string;
}

interface KnowledgeGroup {
  category: string;
  knowledgePoints: KnowledgePoint[];
}

interface DuplicateGroup {
  materialTitle: string;
  keepId: number;
  duplicateIds: number[];
}

export default function QuizHome() {
  const [tab, setTab] = useState<"learn" | "review" | "wrong">("learn");
  const [knowledge, setKnowledge] = useState<KnowledgePoint[]>([]);
  const [groups, setGroups] = useState<KnowledgeGroup[]>([]);
  // 多选的知识点：allKp=true 表示全部，否则 selectedKps 为选中的知识点 id（至少一个）
  const [allKp, setAllKp] = useState(true);
  const [selectedKps, setSelectedKps] = useState<string[]>([]);
  // 多选的题型列表
  const [selectedTypes, setSelectedTypes] = useState<string[]>(["choice"]);
  // 重复知识点检测
  const [duplicateGroups, setDuplicateGroups] = useState<DuplicateGroup[]>([]);
  const [dedupeOpen, setDedupeOpen] = useState(false);
  const [dedupeBusy, setDedupeBusy] = useState(false);
  const [dedupeMsg, setDedupeMsg] = useState("");

  // 上传/学习状态
  const [uploading, setUploading] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [uploadMsg, setUploadMsg] = useState("");
  const [file, setFile] = useState<File | null>(null);

  // 单知识点删除
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [deleteMsg, setDeleteMsg] = useState("");
  // 批量删除模式
  const [deleteMode, setDeleteMode] = useState(false);
  const [deleteSelection, setDeleteSelection] = useState<number[]>([]);
  const [batchDeleting, setBatchDeleting] = useState(false);

  // 分类标签展开状态
  const [expandedCats, setExpandedCats] = useState<Set<string>>(new Set());
  // 正在重命名的分类
  const [renamingCat, setRenamingCat] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);
  // 拖拽排序
  const [dragId, setDragId] = useState<number | null>(null);
  const [overId, setOverId] = useState<number | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);
  const [orderMsg, setOrderMsg] = useState("");

  // 用户选择"保留"后不再重复弹窗
  const dedupeSkipped = useRef(false);

  const loadKnowledge = useCallback(async () => {
    try {
      const res = await fetch("/api/knowledge");
      if (res.ok) {
        const data = await res.json();
        setKnowledge(data.knowledgePoints || []);
        setGroups(data.groups || []);
        const dup = data.duplicateGroups || [];
        setDuplicateGroups(dup);
        // 新加入的分类默认展开
        setExpandedCats((prev) => {
          const cats = (data.groups || []).map((g: KnowledgeGroup) => g.category);
          const next = new Set(prev);
          for (const c of cats) if (!next.has(c)) next.add(c);
          return next;
        });
        // 有重复且尚未处理时，弹出提示（仅当用户之前未选择"保留"）
        if (dup.length > 0 && !dedupeSkipped.current) {
          setDedupeOpen(true);
        }
      }
    } catch {}
  }, []);

  useEffect(() => {
    loadKnowledge();
  }, [loadKnowledge]);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    setUploading(true);
    setUploadMsg("");
    try {
      if (!file && !pasteText.trim()) {
        setUploadMsg("请上传文件或粘贴学习内容");
        return;
      }
      // 部署环境单文件上限 16MB，超限时在浏览器侧直接拦截，避免网关断连报 NetworkError
      if (file && file.size > 16 * 1024 * 1024) {
        setUploadMsg(
          `❌ 文件 ${(file.size / 1024 / 1024).toFixed(1)}MB 超过平台 16MB 上传上限，无法解析。请压缩文件后重试，或直接把文字复制粘贴到输入框。`,
        );
        return;
      }
      const form = new FormData();
      if (file) form.append("file", file);
      if (pasteText.trim()) form.append("text", pasteText);
      form.append("title", file?.name || "粘贴的学习内容");
      // 超时保护：解析+LLM 提取整体较慢，给足时间后给出可理解的提示
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 150 * 1000);
      let res: Response;
      try {
        res = await fetch("/api/materials", {
          method: "POST",
          body: form,
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setUploadMsg(`❌ ${data?.error || "上传失败"}`);
        return;
      }
      setUploadMsg(
        `✅ 已解析 "${data.title}"，提取 ${data.knowledgePointCount} 个知识点，自动分类为「${data.category || "未分类"}」`,
      );
      setPasteText("");
      setFile(null);
      await loadKnowledge();
      setTab("review");
    } catch (e: any) {
      if (e?.name === "AbortError") {
        setUploadMsg(
          "⏱️ 解析超时：文件处理超过 150 秒仍未完成。文件较大或较复杂时容易出现，建议压缩文件（16MB 以内）后重试，或直接把文字复制粘贴到输入框。",
        );
      } else {
        setUploadMsg(
          "❌ 上传失败：网络连接中断（常见原因为文件超过 16MB 上限或解析耗时过长）。请压缩文件后重试，或直接粘贴文本内容。",
        );
      }
    } finally {
      setUploading(false);
    }
  }

  // 清除重复：把重复材料里 keepId 之外的材料整份删除
  async function handleConfirmDedupe() {
    setDedupeBusy(true);
    setDedupeMsg("");
    try {
      const toDeleteMaterialIds: number[] = [];
      for (const g of duplicateGroups) {
        for (const did of g.duplicateIds) toDeleteMaterialIds.push(did);
      }
      const res = await fetch("/api/knowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toDeleteMaterialIds }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "清除失败");
      setDedupeMsg(`✅ 已清除 ${data.deleted} 份重复材料`);
      setDedupeOpen(false);
      setDuplicateGroups([]);
      await loadKnowledge();
    } catch (e: any) {
      setDedupeMsg(`❌ ${e.message || "清除失败"}`);
    } finally {
      setDedupeBusy(false);
    }
  }

  // 保留所有重复项
  function handleKeepAll() {
    dedupeSkipped.current = true;
    setDedupeOpen(false);
  }

  // 删除单个知识点（确认后）
  async function handleDeleteKp(id: number, title: string) {
    if (!window.confirm(`确定删除知识点「${title}」吗？其题目和错题记录也会一并删除。`)) return;
    setDeletingId(id);
    setDeleteMsg("");
    try {
      const res = await fetch("/api/knowledge", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ knowledgePointId: id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "删除失败");
      setDeleteMsg(`✅ 已删除「${title}」`);
      // 若该知识点在选中列表里，移除
      setSelectedKps((prev) => prev.filter((x) => x !== String(id)));
      await loadKnowledge();
    } catch (e: any) {
      setDeleteMsg(`❌ ${e.message || "删除失败"}`);
    } finally {
      setDeletingId(null);
    }
  }

  // 批量删除选中的知识点
  async function handleBatchDelete() {
    const ids = deleteSelection;
    if (ids.length === 0) return;
    const titles = knowledge
      .filter((k) => ids.includes(k.id))
      .map((k) => k.title);
    const preview = titles.length <= 3 ? titles.join("、") : `${titles.slice(0, 3).join("、")} 等 ${titles.length} 个`;
    if (!window.confirm(`确定删除选中的 ${ids.length} 个知识点（${preview}）吗？其题目和错题记录也会一并删除。`)) return;
    setBatchDeleting(true);
    setDeleteMsg("");
    try {
      const res = await fetch("/api/knowledge", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ knowledgePointIds: ids }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "删除失败");
      setDeleteMsg(`✅ 已删除 ${data.deleted} 个知识点`);
      // 从复习选中里移除已删除项
      const idSet = new Set(ids.map(String));
      setSelectedKps((prev) => prev.filter((x) => !idSet.has(x)));
      setDeleteSelection([]);
      setDeleteMode(false);
      await loadKnowledge();
    } catch (e: any) {
      setDeleteMsg(`❌ ${e.message || "删除失败"}`);
    } finally {
      setBatchDeleting(false);
    }
  }

  // 重命名分类标签
  async function handleRenameCategory(oldCat: string) {
    if (renamingCat !== oldCat) {
      setRenamingCat(oldCat);
      setRenameValue(oldCat);
      return;
    }
    const newCat = renameValue.trim();
    if (!newCat || newCat === oldCat) {
      setRenamingCat(null);
      return;
    }
    setRenameBusy(true);
    setDeleteMsg("");
    try {
      const res = await fetch("/api/materials", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ oldCategory: oldCat, newCategory: newCat }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "重命名失败");
      setDeleteMsg(`✅ 标签「${oldCat}」已重命名为「${newCat}」`);
      setRenamingCat(null);
      await loadKnowledge();
    } catch (e: any) {
      setDeleteMsg(`❌ ${e.message || "重命名失败"}`);
    } finally {
      setRenameBusy(false);
    }
  }

  // 拖拽排序：保存某个分类下的知识点顺序
  async function saveOrder(orderedIds: number[]) {
    if (!orderedIds || orderedIds.length < 2) return;
    setSavingOrder(true);
    setOrderMsg("");
    try {
      const res = await fetch("/api/knowledge", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderedIds }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "排序保存失败");
      setOrderMsg(`✅ 已保存 ${data.updated} 个知识点的显示顺序`);
      await loadKnowledge();
    } catch (e: any) {
      setOrderMsg(`❌ ${e.message || "排序保存失败"}`);
    } finally {
      setSavingOrder(false);
    }
  }

  // 在同一个分类组内拖动：把 dragId 放到 overId 前面
  function handleDropInGroup(cat: string, dragKpId: number, overKpId: number) {
    const group = groups.find((g) => g.category === cat);
    if (!group || dragKpId === overKpId) return;
    const arr = [...group.knowledgePoints];
    const from = arr.findIndex((k) => k.id === dragKpId);
    const to = arr.findIndex((k) => k.id === overKpId);
    if (from < 0 || to < 0) return;
    const [moved] = arr.splice(from, 1);
    arr.splice(to, 0, moved);
    saveOrder(arr.map((k) => k.id));
  }

  const allIds = knowledge.map((k) => k.id);

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      {/* 标题栏 */}
      <header className="mb-8 text-center">
        <h1 className="text-3xl font-bold tracking-tight">
          📚 知识点复习助手
        </h1>
        <p className="mt-2 text-muted-foreground">
          上传课堂材料 → 自动分类归档 → 三种题型滚动复习 → 错题分区再练 → 每次生成练习报告
        </p>
      </header>

      {/* 主导航标签 */}
      <div className="mb-6 flex flex-wrap justify-center gap-3">
        <Button
          variant={tab === "learn" ? "default" : "outline"}
          className={tab === "learn" ? "morandi-blue" : ""}
          onClick={() => setTab("learn")}
        >
          <Upload className="mr-1 h-4 w-4" /> 学习材料
        </Button>
        <Button
          variant={tab === "review" ? "default" : "outline"}
          className={tab === "review" ? "morandi-sage" : ""}
          onClick={() => setTab("review")}
        >
          <BookOpen className="mr-1 h-4 w-4" /> 开始复习
        </Button>
        <Link href="/wrong-book">
          <Button variant={tab === "wrong" ? "default" : "outline"} className={tab === "wrong" ? "morandi-pink" : ""}>
            <ListChecks className="mr-1 h-4 w-4" />
            错题本
          </Button>
        </Link>
        <Link href="/archive">
          <Button variant="outline" className="morandi-beige">
            <Archive className="mr-1 h-4 w-4" />
            归档小结
          </Button>
        </Link>
      </div>

      {/* 学习材料上传 */}
      {tab === "learn" && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5" /> 导入课堂材料
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleUpload} className="space-y-4">
              <div className="space-y-2">
                <Label>上传课堂 PPT / 文档</Label>
                <Input
                  type="file"
                  accept=".ppt,.pptx,.pdf,.doc,.docx,.txt,.md"
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                />
                <p className="text-xs text-muted-foreground">
                  支持 PPT、PDF、Word、TXT 等；系统会自动解析文字、归类学科并联网学习
                </p>
              </div>

              <div className="flex items-center gap-3 py-1 text-xs text-muted-foreground">
                <span className="flex-1 border-t" /> 或 <span className="flex-1 border-t" />
              </div>

              <div className="space-y-2">
                <Label>直接粘贴学习内容</Label>
                <Textarea
                  placeholder="把讲义、笔记或知识点文字粘贴到这里..."
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  rows={5}
                />
              </div>

              <Button type="submit" disabled={uploading}>
                {uploading ? (
                  <>
                    <Loader2 className="mr-1 h-4 w-4 animate-spin" /> 解析学习中...
                  </>
                ) : (
                  "解析并学习"
                )}
              </Button>
              {uploadMsg && (
                <p className="text-sm text-muted-foreground">{uploadMsg}</p>
              )}
            </form>
          </CardContent>
        </Card>
      )}

      {/* 开始复习 */}
      {tab === "review" && (
        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <CardTitle>① 选择知识点</CardTitle>
              {knowledge.length > 0 && (
                <div className="flex items-center gap-2">
                  {!deleteMode ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-destructive hover:text-destructive"
                      onClick={() => {
                        setDeleteMode(true);
                        setDeleteSelection([]);
                      }}
                    >
                      <Trash2 className="mr-1 h-3.5 w-3.5" />
                      批量删除
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7"
                      onClick={() => {
                        setDeleteMode(false);
                        setDeleteSelection([]);
                      }}
                    >
                      取消
                    </Button>
                  )}
                </div>
              )}
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                <div
                  className="flex items-center space-x-2 rounded-md border p-3"
                  onClick={() => {
                    setAllKp(true);
                    setSelectedKps([]);
                  }}
                >
                  <Checkbox
                    id="all-kp"
                    className="checkbox-sage"
                    checked={allKp}
                    onCheckedChange={(checked) => {
                      if (checked) {
                        setAllKp(true);
                        setSelectedKps([]);
                      }
                    }}
                  />
                  <Label htmlFor="all-kp" className="flex-1 cursor-pointer">
                    全部知识点（综合复习）
                  </Label>
                </div>

                {knowledge.length === 0 && (
                  <p className="text-sm text-muted-foreground">
                    暂无知识点，请先在「学习材料」导入。
                  </p>
                )}

                {/* 按分类分组展示 */}
                {groups.map((g) => {
                  const expanded = expandedCats.has(g.category);
                  const groupSelected = g.knowledgePoints.filter((k) =>
                    !allKp && selectedKps.includes(String(k.id)),
                  ).length;
                  return (
                    <div key={g.category} className="overflow-hidden rounded-md border">
                      {/* 分类头 */}
                      <div className="flex items-center gap-2 bg-muted/60 px-3 py-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 w-6 p-0"
                          onClick={() =>
                            setExpandedCats((prev) => {
                              const next = new Set(prev);
                              if (next.has(g.category)) next.delete(g.category);
                              else next.add(g.category);
                              return next;
                            })
                          }
                        >
                          {expanded ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </Button>

                        {renamingCat === g.category ? (
                          <div className="flex flex-1 items-center gap-1">
                            <Input
                              value={renameValue}
                              onChange={(e) => setRenameValue(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") handleRenameCategory(g.category);
                                if (e.key === "Escape") setRenamingCat(null);
                              }}
                              className="h-7"
                              autoFocus
                            />
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 px-2"
                              disabled={renameBusy}
                              onClick={() => handleRenameCategory(g.category)}
                            >
                              {renameBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                "保存"
                              )}
                            </Button>
                          </div>
                        ) : (
                          <>
                            <span className="flex-1 font-medium text-sm">
                              {g.category}
                            </span>
                            <Badge variant="secondary" className="shrink-0">
                              {g.knowledgePoints.length} 个知识点
                            </Badge>
                            {!allKp && groupSelected > 0 && (
                              <Badge className="shrink-0 checkbox-blue">
                                已选 {groupSelected}
                              </Badge>
                            )}
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 w-6 p-0 text-muted-foreground"
                              title={`重命名「${g.category}」标签`}
                              disabled={deleteMode}
                              onClick={() => {
                                setRenamingCat(g.category);
                                setRenameValue(g.category);
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                      </div>

                      {/* 展开的知识点 */}
                      {expanded && (
                        <div className="divide-y divide-border/60">
                          {g.knowledgePoints.map((k) => (
                            <div
                              key={k.id}
                              draggable={!deleteMode}
                              onDragStart={(e) => {
                                setDragId(k.id);
                                e.dataTransfer.effectAllowed = "move";
                              }}
                              onDragOver={(e) => {
                                e.preventDefault();
                                setOverId(k.id);
                              }}
                              onDragLeave={() => setOverId((o) => (o === k.id ? null : o))}
                              onDrop={(e) => {
                                e.preventDefault();
                                if (dragId != null) {
                                  handleDropInGroup(g.category, dragId, k.id);
                                }
                                setDragId(null);
                                setOverId(null);
                              }}
                              onDragEnd={() => {
                                setDragId(null);
                                setOverId(null);
                              }}
                              className={`flex items-start space-x-2 p-3 ${
                                deleteMode && deleteSelection.includes(k.id)
                                  ? "bg-destructive/5"
                                  : ""
                              } ${overId === k.id && !deleteMode ? "bg-accent/60" : ""} ${
                                dragId === k.id && !deleteMode ? "opacity-50" : ""
                              } cursor-pointer`}
                            >
                              {!deleteMode && (
                                <GripVertical className="mt-1 h-4 w-4 shrink-0 text-muted-foreground/60" />
                              )}
                              {deleteMode ? (
                                <Checkbox
                                  id={`del-${k.id}`}
                                  className="checkbox-destructive mt-1"
                                  checked={deleteSelection.includes(k.id)}
                                  onCheckedChange={(checked) => {
                                    setDeleteSelection((prev) =>
                                      checked
                                        ? prev.includes(k.id)
                                          ? prev
                                          : [...prev, k.id]
                                        : prev.filter((x) => x !== k.id),
                                    );
                                  }}
                                />
                              ) : (
                                <Checkbox
                                  id={`kp-${k.id}`}
                                  className="checkbox-blue mt-1"
                                  checked={!allKp && selectedKps.includes(String(k.id))}
                                  onCheckedChange={(checked) => {
                                    setAllKp(false);
                                    setSelectedKps((prev) => {
                                      const has = prev.includes(String(k.id));
                                      if (checked && !has) return [...prev, String(k.id)];
                                      if (!checked && has) return prev.filter((x) => x !== String(k.id));
                                      return prev;
                                    });
                                  }}
                                />
                              )}
                              <div className="flex-1">
                                <Label
                                  htmlFor={deleteMode ? `del-${k.id}` : `kp-${k.id}`}
                                  className="font-medium"
                                >
                                  {k.title}
                                </Label>
                                {k.materialTitle && (
                                  <p className="text-xs text-muted-foreground">
                                    {k.materialTitle}
                                  </p>
                                )}
                              </div>
                              {!deleteMode && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive"
                                  title={`删除「${k.title}」`}
                                  disabled={deletingId === k.id}
                                  onClick={() => handleDeleteKp(k.id, k.title)}
                                >
                                  {deletingId === k.id ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Trash2 className="h-3.5 w-3.5" />
                                  )}
                                </Button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* 排序与删除说明 */}
                <div className="flex items-center justify-between">
                  {!allKp && selectedKps.length === 0 && !deleteMode && (
                    <p className="text-sm text-red-500">请至少选择一个知识点</p>
                  )}
                  {!deleteMode ? (
                    <span className="ml-auto text-xs text-muted-foreground">
                      按住 ≡ 拖拽可调整顺序，点击 ✎ 重命名标签
                    </span>
                  ) : (
                    <span className="ml-auto text-xs text-muted-foreground">
                      勾选要删除的知识点，可多选
                    </span>
                  )}
                </div>

                {orderMsg && (
                  <p className="text-sm text-muted-foreground">{orderMsg}</p>
                )}

                {deleteMode && (
                  <div className="mt-3 flex items-center justify-between gap-2 rounded-md border border-dashed p-3">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() =>
                        setDeleteSelection(
                          deleteSelection.length === allIds.length
                            ? []
                            : allIds,
                        )
                      }
                    >
                      {deleteSelection.length === allIds.length
                        ? "取消全选"
                        : "全选"}
                    </Button>
                    <span className="text-xs text-muted-foreground">
                      已选 {deleteSelection.length} / {allIds.length} 个
                    </span>
                    <Button
                      variant="destructive"
                      size="sm"
                      className="h-7"
                      disabled={deleteSelection.length === 0 || batchDeleting}
                      onClick={handleBatchDelete}
                    >
                      {batchDeleting ? (
                        <>
                          <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                          删除中…
                        </>
                      ) : (
                        <>
                          <Trash2 className="mr-1 h-3.5 w-3.5" />
                          删除已选（{deleteSelection.length}）
                        </>
                      )}
                    </Button>
                  </div>
                )}

                {deleteMsg && (
                  <p className="text-sm text-muted-foreground">{deleteMsg}</p>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>② 选择题型</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                {[
                  { v: "choice", l: "单选题" },
                  { v: "fill", l: "填空题" },
                  { v: "judgment", l: "判断题" },
                ].map((t) => (
                  <div
                    key={t.v}
                    className="flex items-center space-x-2 rounded-md border p-3"
                  >
                    <Checkbox
                      id={`qt-${t.v}`}
                      className="checkbox-pink"
                      checked={selectedTypes.includes(t.v)}
                      onCheckedChange={(checked) => {
                        setSelectedTypes((prev) => {
                          if (checked) {
                            return prev.includes(t.v)
                              ? prev
                              : [...prev, t.v];
                          }
                          // 至少保留一个题型
                          if (prev.length <= 1) return prev;
                          return prev.filter((x) => x !== t.v);
                        });
                      }}
                    />
                    <Label htmlFor={`qt-${t.v}`} className="flex-1 cursor-pointer">
                      {t.l}
                    </Label>
                  </div>
                ))}
                <p className="text-xs text-muted-foreground">
                  可多选，出题时会混合生成所选题型（总题数分配到各题型）
                </p>
              </div>

              <div className="mt-4">
                <Label>出题数量（每题型）</Label>
                <Input type="number" defaultValue={3} min={1} max={6} className="mt-2 w-32" />
              </div>

              <Button
                className="mt-6 w-full"
                disabled={knowledge.length === 0 || (!allKp && selectedKps.length === 0)}
                onClick={() => {
                  const num = (
                    document.querySelector('input[type="number"]') as HTMLInputElement
                  )?.value || "3";
                  const typesStr = selectedTypes.join(",");
                  const kpParam = allKp ? "all" : selectedKps.join(",");
                  window.location.href = `/review?type=${typesStr}&kp=${kpParam}&count=${num}`;
                }}
              >
                开始答题
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* 重复知识点检测弹窗 */}
      <AlertDialog open={dedupeOpen} onOpenChange={setDedupeOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>检测到重复上传的材料</AlertDialogTitle>
            <AlertDialogDescription>
              检测到 {duplicateGroups.length} 份材料疑似被重复上传（可能是
              PPT 传了多份）。是否清除多余的重复项，每种只保留一份？
            </AlertDialogDescription>
          </AlertDialogHeader>

          {/* 重复组明细（最多展示前几组） */}
          <div className="max-h-40 overflow-y-auto rounded-md border p-2 text-sm">
            {duplicateGroups.slice(0, 8).map((g, i) => (
              <div key={i} className="mb-1 flex items-center justify-between gap-2">
                <span className="truncate">《{g.materialTitle}》</span>
                <Badge variant="secondary" className="shrink-0">
                  重复 {g.duplicateIds.length + 1} 份
                </Badge>
              </div>
            ))}
            {duplicateGroups.length > 8 && (
              <p className="text-xs text-muted-foreground">
                还有 {duplicateGroups.length - 8} 组...
              </p>
            )}
          </div>

          {dedupeMsg && (
            <p className={"text-sm " + (dedupeMsg.startsWith("❌") ? "text-red-500" : "text-green-600")}>
              {dedupeMsg}
            </p>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel onClick={handleKeepAll} disabled={dedupeBusy}>
              保留全部
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmDedupe} disabled={dedupeBusy}>
              {dedupeBusy ? (
                <>
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" /> 清除中...
                </>
              ) : (
                "清除多余，只留一份"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}