"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  CheckCircle2,
  XCircle,
  Trash2,
  RefreshCw,
  ArrowLeft,
  Loader2,
  BookOpenCheck,
} from "lucide-react";

interface WrongItem {
  wrongId: number;
  questionId: number;
  wrongTimes: number;
  mastered: boolean;
  lastWrongAt?: string;
  kpTitle: string;
  category: string;
  question: {
    id: number;
    type: "choice" | "fill" | "judgment";
    stem: string;
    options?: string[];
    answer: string;
    explanation?: string;
  } | null;
}

const TYPE_LABEL: Record<string, string> = {
  choice: "单选",
  fill: "填空",
  judgment: "判断",
};

export default function WrongBookClient() {
  const [items, setItems] = useState<WrongItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<"list" | "review">("list");
  // 当前复习队列（滚动复习=全部未掌握；针对性=单题或单个分类）
  const [reviewQueue, setReviewQueue] = useState<WrongItem[]>([]);
  const [reviewTitle, setReviewTitle] = useState("滚动复习");
  const [reviewIndex, setReviewIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [results, setResults] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);

  const router = useRouter();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/wrong-book");
      const data = await res.json();
      const list = (data.wrongQuestions || []).filter((w: any) => w.question);
      // 未掌握优先
      list.sort((a: any, b: any) => Number(a.mastered) - Number(b.mastered));
      setItems(list);
    } catch {}
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const unMastered = items.filter((i) => !i.mastered);
  const mastered = items.filter((i) => i.mastered);

  // 进入复习：queue 为本次要重做的错题列表，title 用于界面标识
  function startReview(queue: WrongItem[], title: string) {
    if (!queue.length) return;
    setReviewQueue(queue);
    setReviewTitle(title);
    setMode("review");
    setReviewIndex(0);
    setAnswers({});
    setResults({});
  }

  // 原有入口：滚动复习全部未掌握错题
  function startRollingReview() {
    startReview(unMastered, "滚动复习");
  }

  // 针对性入口：单独重做一道错题
  function startSingleReview(item: WrongItem) {
    startReview([item], "单题重做");
  }

  // 针对性入口：重做某个知识点分类下的全部错题
  function startCategoryReview(category: string, list: WrongItem[]) {
    startReview(list, `「${category}」重做`);
  }

  const reviewItem = reviewQueue[reviewIndex];
  const reviewTotal = reviewQueue.length;
  const isLast = reviewIndex + 1 >= reviewTotal;

  async function submitReview() {
    const item = reviewItem;
    if (!item) return;
    const userAnswer = answers[String(item.questionId)]?.trim();
    if (!userAnswer) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionId: item.questionId, userAnswer }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "判分失败");
      setResults((r) => ({ ...r, [String(item.questionId)]: data.correct }));
      // 答对则标记掌握
      if (data.correct) {
        await fetch("/api/wrong-book", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ wrongId: item.wrongId, mastered: true }),
        });
      }
    } catch (e: any) {
      alert(e.message || "判分失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function removeWrong(wrongId: number) {
    if (!confirm("确定从错题本移除这道题吗？")) return;
    await fetch("/api/wrong-book", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wrongId }),
    });
    await load();
  }

  async function removeInReview() {
    const item = reviewItem;
    if (!item) return;
    await fetch("/api/wrong-book", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wrongId: item.wrongId }),
    });
    // 删除后刷新
    await load();
    setMode("list");
  }

  // 滚动复习模式
  if (mode === "review" && reviewItem) {
    const isCorrect = results[String(reviewItem.questionId)];
    const answered = isCorrect !== undefined;
    const q = reviewItem.question!;

    return (
      <div className="mx-auto max-w-2xl px-4 py-8">
        <div className="mb-4 flex items-center justify-between">
          <Button variant="ghost" size="sm" onClick={() => setMode("list")}>
            <ArrowLeft className="mr-1 h-4 w-4" /> 返回错题本
          </Button>
          <div className="flex items-center gap-2">
            <Badge variant="secondary">
              {reviewTitle} {reviewIndex + 1} / {reviewTotal}
            </Badge>
            <Badge variant="outline">{TYPE_LABEL[q.type]}</Badge>
          </div>
        </div>

        <Card>
          <CardContent className="space-y-4 pt-6">
            <p className="text-lg leading-relaxed font-medium">{q.stem}</p>

            {!answered && (
              <>
                {q.type === "choice" && q.options && (
                  <RadioGroup
                    value={answers[String(q.id)] || ""}
                    onValueChange={(v) =>
                      setAnswers((a) => ({ ...a, [String(q.id)]: v }))
                    }
                  >
                    {q.options.map((opt, i) => (
                      <div key={i} className="flex items-center space-x-2 rounded-md border p-3">
                        <RadioGroupItem value={opt} id={`ro-${i}`} />
                        <Label htmlFor={`ro-${i}`} className="flex-1 cursor-pointer">
                          {opt}
                        </Label>
                      </div>
                    ))}
                  </RadioGroup>
                )}
                {q.type === "fill" && (
                  <Input
                    placeholder="填写答案"
                    value={answers[String(q.id)] || ""}
                    onChange={(e) =>
                      setAnswers((a) => ({ ...a, [String(q.id)]: e.target.value }))
                    }
                  />
                )}
                {q.type === "judgment" && (
                  <RadioGroup
                    value={answers[String(q.id)] || ""}
                    onValueChange={(v) =>
                      setAnswers((a) => ({ ...a, [String(q.id)]: v }))
                    }
                  >
                    <div className="flex items-center space-x-2 rounded-md border p-3">
                      <RadioGroupItem value="对" id="t" />
                      <Label htmlFor="t">对（√）</Label>
                    </div>
                    <div className="flex items-center space-x-2 rounded-md border p-3">
                      <RadioGroupItem value="错" id="f" />
                      <Label htmlFor="f">错（×）</Label>
                    </div>
                  </RadioGroup>
                )}

                <Button
                  className="w-full"
                  disabled={!answers[String(q.id)]?.trim() || submitting}
                  onClick={submitReview}
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    "提交"
                  )}
                </Button>
              </>
            )}

            {answered && (
              <div className="space-y-4">
                <div className="flex items-center gap-2">
                  {isCorrect ? (
                    <>
                      <CheckCircle2 className="h-6 w-6 text-emerald-500" />
                      <span className="text-lg font-semibold text-emerald-600">这次答对了，已标记掌握</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="h-6 w-6 text-destructive" />
                      <span className="text-lg font-semibold text-destructive">仍答错，将继续留在错题库</span>
                    </>
                  )}
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">正确答案</p>
                  <p className="mt-1 rounded-md bg-muted p-3">{q.answer}</p>
                </div>
                {q.explanation && (
                  <p className="rounded-md bg-muted p-3 text-sm">{q.explanation}</p>
                )}
                <div className="flex gap-3">
                  <Button
                    className="flex-1"
                    onClick={() => {
                      if (reviewIndex + 1 < reviewTotal) {
                        setReviewIndex(reviewIndex + 1);
                        setAnswers({});
                        setResults({});
                      } else {
                        setMode("list");
                        load();
                      }
                    }}
                  >
                    {isLast ? "完成，返回错题本" : "下一题 →"}
                  </Button>
                  <Button variant="outline" onClick={removeInReview}>
                    <Trash2 className="mr-1 h-4 w-4" /> 移除该题
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  // 错题本列表
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">错题本</h1>
          <p className="text-sm text-muted-foreground">
            答错的题自动收录，滚动复习直至掌握
          </p>
        </div>
        <Button variant="outline" onClick={() => router.push("/")}>
          <ArrowLeft className="mr-1 h-4 w-4" /> 返回首页
        </Button>
      </div>

      {loading ? (
        <div className="flex justify-center py-16 text-muted-foreground">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      ) : items.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            <BookOpenCheck className="mx-auto h-10 w-10 mb-3" />
            <p>还没有错题，去首页开始复习吧～</p>
            <Button className="mt-4" onClick={() => router.push("/")}>
              去复习
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {unMastered.length > 0 && (
            <Button className="w-full" onClick={startRollingReview}>
              <RefreshCw className="mr-1 h-4 w-4" />
              滚动复习未掌握错题（{unMastered.length}）
            </Button>
          )}

          {unMastered.length > 0 && (
            <div className="space-y-3">
              <h2 className="font-semibold text-muted-foreground">未掌握（{unMastered.length}）</h2>
              {groupByCategory(unMastered).map(({ category, list }) => (
                <CategorySection
                  key={`um-${category}`}
                  category={category}
                  list={list}
                  onRemove={removeWrong}
                  onReviewItem={startSingleReview}
                  onReviewCategory={startCategoryReview}
                />
              ))}
            </div>
          )}

          {mastered.length > 0 && (
            <div className="space-y-3 pt-4">
              <h2 className="font-semibold text-muted-foreground">已掌握（{mastered.length}）</h2>
              {groupByCategory(mastered).map(({ category, list }) => (
                <CategorySection
                  key={`m-${category}`}
                  category={category}
                  list={list}
                  onRemove={removeWrong}
                  onReviewItem={startSingleReview}
                  onReviewCategory={startCategoryReview}
                  mastered
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function groupByCategory(items: WrongItem[]) {
  const map = new Map<string, WrongItem[]>();
  for (const item of items) {
    const cat = item.category || "未分类";
    if (!map.has(cat)) map.set(cat, []);
    map.get(cat)!.push(item);
  }
  return [...map.entries()].map(([category, list]) => ({ category, list }));
}

// 按知识点分区：每个分类一个编号标题，区内展示错题卡；支持整区重做
function CategorySection({
  category,
  list,
  onRemove,
  onReviewItem,
  onReviewCategory,
  mastered,
}: {
  category: string;
  list: WrongItem[];
  onRemove: (id: number) => void;
  onReviewItem: (item: WrongItem) => void;
  onReviewCategory: (category: string, list: WrongItem[]) => void;
  mastered?: boolean;
}) {
  return (
    <div className="overflow-hidden rounded-lg border">
      <div className="flex items-center justify-between bg-muted/60 px-3 py-2">
        <span className="font-semibold text-sm">{category}</span>
        <div className="flex items-center gap-2">
          <Badge variant="secondary">{list.length} 题</Badge>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => onReviewCategory(category, list)}
            title={`重做「${category}」全部 ${list.length} 道错题`}
          >
            <RefreshCw className="mr-1 h-3.5 w-3.5" />
            重做本分类
          </Button>
        </div>
      </div>
      <div className="divide-y divide-border/60">
        {list.map((item) => (
          <WrongCard
            key={item.wrongId}
            item={item}
            onRemove={onRemove}
            onReview={onReviewItem}
            mastered={mastered}
          />
        ))}
      </div>
    </div>
  );
}

function WrongCard({
  item,
  onRemove,
  onReview,
  mastered,
}: {
  item: WrongItem;
  onRemove: (id: number) => void;
  onReview: (item: WrongItem) => void;
  mastered?: boolean;
}) {
  const q = item.question;
  return (
    <Card className={mastered ? "opacity-70" : ""}>
      <CardContent className="py-4">
        <div className="mb-2 flex items-center gap-2">
          <Badge variant={mastered ? "secondary" : "destructive"}>
            {TYPE_LABEL[q?.type || ""]}
          </Badge>
          <Badge variant="outline">
            {item.wrongTimes} 次答错
          </Badge>
          {mastered && <Badge variant="secondary">已掌握</Badge>}
        </div>
        <p className="font-medium text-sm">{q?.stem}</p>
        {q?.options && q.options.length > 0 && (
          <p className="mt-1 text-xs text-muted-foreground">{q.options.join("  |  ")}</p>
        )}
        <div className="mt-3 flex items-center justify-between">
          <span className="text-sm text-emerald-600">答案：{q?.answer}</span>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => onReview(item)}
              title="只重做这一道错题"
            >
              <RefreshCw className="mr-1 h-3.5 w-3.5" />
              重做此题
            </Button>
            <Button variant="ghost" size="icon" onClick={() => onRemove(item.wrongId)}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}