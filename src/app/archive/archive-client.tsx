"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Loader2, ArrowLeft, ClipboardList } from "lucide-react";

interface Report {
  id: number;
  totalCount: number;
  correctCount: number;
  accuracy: number;
  masteredKps: string[];
  unmasteredKps: string[];
  suggestion: string;
  createdAt: string;
}

function formatTime(s: string) {
  if (!s) return "";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function ArchiveClient() {
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/reports");
      if (res.ok) {
        const data = await res.json();
        setReports(data.reports || []);
      }
    } catch {
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Link href="/">
          <Button variant="outline" size="sm">
            <ArrowLeft className="mr-1 h-4 w-4" /> 返回首页
          </Button>
        </Link>
        <span className="text-sm text-muted-foreground">
          共 {reports.length} 份练习报告
        </span>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : reports.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <ClipboardList className="h-10 w-10 text-muted-foreground/60" />
            <p className="text-muted-foreground">还没有练习报告</p>
            <p className="text-sm text-muted-foreground/80">
              完成一次「开始复习」后，系统会自动生成正确率、掌握情况和复习建议并归档到这里。
            </p>
            <Link href="/">
              <Button className="morandi-sage" size="sm">去开始一轮复习</Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        reports.map((r) => (
          <Card key={r.id}>
            <CardContent className="pt-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-16 w-16 items-center justify-center rounded-full text-sm font-bold ${
                      r.accuracy >= 80
                        ? "morandi-sage"
                        : r.accuracy >= 60
                          ? "morandi-blue"
                          : "morandi-pink"
                    }`}
                  >
                    {r.accuracy}%
                  </div>
                  <div>
                    <p className="text-sm font-medium">
                      正确 {r.correctCount} / 共 {r.totalCount} 题
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatTime(r.createdAt)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-4 grid gap-3 md:grid-cols-2">
                <div className="rounded-md border border-green-200 bg-green-50/60 p-3">
                  <p className="mb-1 text-xs font-medium text-green-700">
                    ✓ 已掌握知识点
                  </p>
                  {r.masteredKps.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {r.masteredKps.map((k) => (
                        <Badge key={k} variant="secondary" className="bg-green-100 text-green-800">
                          {k}
                        </Badge>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">暂无</p>
                  )}
                </div>

                <div className="rounded-md border border-red-200 bg-red-50/60 p-3">
                  <p className="mb-1 text-xs font-medium text-red-700">
                    ✗ 未掌握知识点
                  </p>
                  {r.unmasteredKps.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {r.unmasteredKps.map((k) => (
                        <Badge key={k} variant="secondary" className="bg-red-100 text-red-800">
                          {k}
                        </Badge>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">本次全部掌握 🎉</p>
                  )}
                </div>
              </div>

              {r.suggestion && (
                <div className="mt-3 rounded-md border border-blue-200 bg-blue-50/60 p-3">
                  <p className="mb-1 text-xs font-medium text-blue-700">
                    💡 建议复习方向
                  </p>
                  <p className="text-sm whitespace-pre-line">{r.suggestion}</p>
                </div>
              )}
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}