"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Badge } from "@/components/ui/badge";
import {
  Loader2,
  ArrowLeft,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Archive,
} from "lucide-react";

interface QuizQuestion {
  id: number;
  type: "choice" | "fill" | "judgment";
  stem: string;
  options?: string[];
}

interface Result {
  correct: boolean;
  correctAnswer: string;
  explanation: string;
}

const TYPE_LABEL: Record<string, string> = {
  choice: "单选题",
  fill: "填空题",
  judgment: "判断题",
};

// 打乱数组顺序（洗牌）
function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export default function ReviewClient({
  searchParams,
}: {
  searchParams: { type?: string; kp?: string; count?: string };
}) {
  const typeStr = searchParams.type || "choice";
  // 支持多题型（逗号分隔），去重、过滤合法值
  const types = [
    ...new Set(
      typeStr
        .split(",")
        .map((t) => t.trim())
        .filter((t): t is "choice" | "fill" | "judgment" =>
          t === "choice" || t === "fill" || t === "judgment",
        ),
    ),
  ];
  const typesLabel =
    types.length === 1 ? TYPE_LABEL[types[0]] : types.map((t) => TYPE_LABEL[t]).join(" / ");
  const typesKey = types.join(",");
  const kpParam = searchParams.kp || "all";
  // 支持多知识点（逗号分隔），解析为 id 数组；"all" 表示全部
  const kpIds = kpParam === "all"
    ? []
    : kpParam
        .split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => !Number.isNaN(n) && n > 0)
        .filter((n, i, arr) => arr.indexOf(n) === i);
  const kpKey = kpIds.join(",");
  const count = Math.min(Math.max(parseInt(searchParams.count || "3") || 3, 1), 6);

  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [current, setCurrent] = useState(0);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [results, setResults] = useState<Record<number, Result>>({});
  const [submitting, setSubmitting] = useState(false);
  const startedRef = useRef(false);

  const router = useRouter();

  const start = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/questions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          types,
          count,
          knowledgePointIds: kpKey === "all" ? undefined : kpKey.split(",").map(Number),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "出题失败");
      const qs = (data.questions || []).map((q: any) => ({
        id: q.id,
        type: q.type,
        stem: q.stem,
        options: q.options,
      }));
      if (qs.length === 0) throw new Error("没有生成到题目，请稍后重试");
      // 打乱混合题型顺序，避免一种题型集中在一起
      setQuestions(shuffle(qs));
    } catch (e: any) {
      setError(e.message || "出题失败");
    } finally {
      setLoading(false);
    }
  }, [typesKey, types, count, kpKey]);

  useEffect(() => {
    if (!startedRef.current) {
      startedRef.current = true;
      start();
    }
  }, [start]);

  const q = questions[current];
  const done = Object.keys(results).length;
  const total = questions.length;

  async function submitAnswer() {
    if (!q) return;
    const userAnswer = answers[q.id]?.trim();
    if (!userAnswer) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionId: q.id, userAnswer }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "判分失败");
      setResults((r) => ({
        ...r,
        [q.id]: {
          correct: data.correct,
          correctAnswer: data.correctAnswer,
          explanation: data.explanation || "",
        },
      }));
    } catch (e: any) {
      alert(e.message || "判分失败");
    } finally {
      setSubmitting(false);
    }
  }

  const correctCount = Object.values(results).filter((r) => r.correct).length;

  // 完成页：自动上报练习报告
  const [report, setReport] = useState<any>(null);
  const [reporting, setReporting] = useState(false);
  const reportSentRef = useRef(false);

  useEffect(() => {
    if (total > 0 && done >= total && !reportSentRef.current && !reporting) {
      reportSentRef.current = true;
      setReporting(true);
      const items = questions.map((qq) => ({
        questionId: qq.id,
        correct: !!results[qq.id]?.correct,
      }));
      fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      })
        .then((res) => res.json())
        .then((data) => {
          if (!data.error) setReport(data);
        })
        .catch(() => {})
        .finally(() => setReporting(false));
    }
  }, [total, done, questions, results, reporting]);

  // 完成页
  if (total > 0 && done >= total) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12">
        <Card>
          <CardContent className="space-y-4 pt-6">
            <div className="text-center">
              <h1 className="text-2xl font-bold">🎉 本轮复习完成</h1>
              <p className="mt-2 text-muted-foreground">
                共 {total} 题，答对 {correctCount}，答错 {total - correctCount}，答错题已自动加入错题库。
              </p>
              <Badge className="mt-3">
                正确率 {Math.round((correctCount / total) * 100)}%
              </Badge>
            </div>

            {/* 练习报告 */}
            <div className="rounded-md border p-4">
              <div className="mb-3 flex items-center justify-between">
                <p className="flex items-center gap-1.5 text-sm font-semibold">
                  <Archive className="h-4 w-4" /> 本次练习报告
                </p>
                {reporting && (
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                )}
              </div>
              {report ? (
                <div className="space-y-3 text-sm">
                  <p>
                    正确率 <b className="text-emerald-600">{report.accuracy}%</b>
                    ，共 {report.totalCount} 题，答对 {report.correctCount} 题。
                  </p>
                  <div>
                    <p className="font-medium text-emerald-700">✓ 已掌握知识点</p>
                    {report.masteredKps && report.masteredKps.length > 0 ? (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {report.masteredKps.map((k: string) => (
                          <Badge key={k} variant="secondary" className="bg-green-100 text-green-800">
                            {k}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <p className="text-muted-foreground">暂无</p>
                    )}
                  </div>
                  <div>
                    <p className="font-medium text-red-700">✗ 未掌握知识点</p>
                    {report.unmasteredKps && report.unmasteredKps.length > 0 ? (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {report.unmasteredKps.map((k: string) => (
                          <Badge key={k} variant="secondary" className="bg-red-100 text-red-800">
                            {k}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <p className="text-muted-foreground">本次全部掌握 🎉</p>
                    )}
                  </div>
                  {report.suggestion && (
                    <div>
                      <p className="font-medium text-blue-700">💡 建议复习方向</p>
                      <p className="mt-1 whitespace-pre-line rounded-md bg-blue-50 p-2">
                        {report.suggestion}
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {reporting ? "正在生成练习报告..." : "报告已归档，可在「归档小结」中查看。"}
                </p>
              )}
            </div>

            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <Button variant="outline" onClick={() => window.location.reload()}>
                <RefreshCw className="mr-1 h-4 w-4" /> 再来一轮
              </Button>
              <Button variant="outline" onClick={() => router.push("/")}>
                返回首页
              </Button>
              <Button onClick={() => router.push("/wrong-book")}>
                <CheckCircle2 className="mr-1 h-4 w-4" /> 去错题库复习
              </Button>
              <Button variant="outline" className="morandi-beige" onClick={() => router.push("/archive")}>
                <Archive className="mr-1 h-4 w-4" /> 查看归档小结
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <div className="mb-6 flex items-center justify-between">
        <Button variant="ghost" size="sm" onClick={() => router.push("/")}>
          <ArrowLeft className="mr-1 h-4 w-4" /> 返回
        </Button>
        <Badge variant="secondary">{typesLabel}</Badge>
      </div>

      {/* 进度 */}
      <div className="mb-4">
        <div className="mb-1 flex justify-between text-sm text-muted-foreground">
          <span>
            进度 {Math.min(done + (q && results[q.id] ? 1 : 0) + (q && !results[q.id] && answers[q.id] ? 0.5 : 0), total)} / {total}
          </span>
          <span>答对 {correctCount}</span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-all"
            style={{
              width: `${total ? (done / total) * 100 : 0}%`,
            }}
          />
        </div>
      </div>

      {loading && (
        <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
          <Loader2 className="h-8 w-8 animate-spin" />
          <p className="mt-3">正在联网学习中，生成题目...</p>
        </div>
      )}

      {error && (
        <Card>
          <CardContent className="py-8 text-center">
            <XCircle className="mx-auto h-8 w-8 text-destructive" />
            <p className="mt-3 text-muted-foreground">{error}</p>
            <Button className="mt-4" onClick={() => router.push("/")}>
              <ArrowLeft className="mr-1 h-4 w-4" /> 返回首页
            </Button>
          </CardContent>
        </Card>
      )}

      {q && !results[q.id] && (
        <Card key={q.id}>
          <CardHeader>
            <CardTitle className="text-lg leading-relaxed">{q.stem}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {q.type === "choice" && q.options && (
              <RadioGroup
                value={answers[q.id] || ""}
                onValueChange={(v) =>
                  setAnswers((a) => ({ ...a, [q.id]: v }))
                }
              >
                {q.options.map((opt, i) => (
                  <div key={i} className="flex items-start space-x-2 rounded-md border p-3">
                    <RadioGroupItem value={opt} id={`opt-${i}`} />
                    <Label htmlFor={`opt-${i}`} className="flex-1 cursor-pointer">
                      {opt}
                    </Label>
                  </div>
                ))}
              </RadioGroup>
            )}

            {q.type === "fill" && (
              <div>
                <Label htmlFor="fill-answer">在此输入答案</Label>
                <Input
                  id="fill-answer"
                  className="mt-2"
                  placeholder="填写答案"
                  value={answers[q.id] || ""}
                  onChange={(e) =>
                    setAnswers((a) => ({ ...a, [q.id]: e.target.value }))
                  }
                />
              </div>
            )}

            {q.type === "judgment" && (
              <RadioGroup
                value={answers[q.id] || ""}
                onValueChange={(v) =>
                  setAnswers((a) => ({ ...a, [q.id]: v }))
                }
              >
                <div className="flex items-center space-x-2 rounded-md border p-3">
                  <RadioGroupItem value="对" id="j-true" />
                  <Label htmlFor="j-true">对（√）</Label>
                </div>
                <div className="flex items-center space-x-2 rounded-md border p-3">
                  <RadioGroupItem value="错" id="j-false" />
                  <Label htmlFor="j-false">错（×）</Label>
                </div>
              </RadioGroup>
            )}

            <div className="flex gap-3 pt-2">
              <Button
                className="flex-1"
                disabled={!answers[q.id]?.trim() || submitting}
                onClick={submitAnswer}
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  "提交答案"
                )}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* 结果反馈 */}
      {q && results[q.id] && (
        <Card>
          <CardContent className="space-y-4 pt-6">
            <div className="flex items-center gap-2">
              {results[q.id].correct ? (
                <>
                  <CheckCircle2 className="h-6 w-6 text-emerald-500" />
                  <span className="text-lg font-semibold text-emerald-600">回答正确</span>
                </>
              ) : (
                <>
                  <XCircle className="h-6 w-6 text-destructive" />
                  <span className="text-lg font-semibold text-destructive">回答错误</span>
                </>
              )}
              <Badge className={results[q.id].correct ? "bg-emerald-500" : "bg-destructive"}>
                {results[q.id].correct ? "＋答对" : "已记入错题库"}
              </Badge>
            </div>

            <div>
              <p className="text-sm font-medium text-muted-foreground">正确答案</p>
              <p className="mt-1 rounded-md bg-muted p-3">{results[q.id].correctAnswer}</p>
            </div>
            {results[q.id].explanation && (
              <div>
                <p className="text-sm font-medium text-muted-foreground">解析</p>
                <p className="mt-1 rounded-md bg-muted p-3 text-sm">{results[q.id].explanation}</p>
              </div>
            )}

            <Button
              className="w-full"
              onClick={() => {
                if (current + 1 < total) {
                  setCurrent(current + 1);
                } else {
                  // 已完成
                  setCurrent(total);
                }
              }}
            >
              {current + 1 < total ? "下一题 →" : "查看结果"}
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}