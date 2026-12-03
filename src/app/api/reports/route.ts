import { NextRequest, NextResponse } from "next/server";
import { HeaderUtils } from "coze-coding-dev-sdk";
import { db } from "@/lib/db";
import { practiceReports, questions, knowledgePoints } from "@/storage/database/shared/schema";
import { generateReviewSuggestion } from "@/lib/ai";
import { inArray, desc } from "drizzle-orm";

/**
 * 生成一次练习报告（在整轮复习完成后调用）。
 * body: { items: { questionId: number; correct: boolean }[] }
 * 服务端根据题目 id 反查知识点，统计正确率、已掌握/未掌握知识点，并生成复习建议。
 */
export async function POST(request: NextRequest) {
  const forwardHeaders = HeaderUtils.extractForwardHeaders(request.headers);
  try {
    const body = await request.json().catch(() => ({}));
    const items: { questionId: number; correct: boolean }[] = Array.isArray(body?.items)
      ? body.items.filter(
          (it: any) => it && Number(it.questionId) > 0 && typeof it.correct === "boolean",
        )
      : [];

    if (items.length === 0) {
      return NextResponse.json({ error: "缺少答题记录" }, { status: 400 });
    }

    const d = await db();
    const qIds = [...new Set(items.map((it) => Number(it.questionId)))];
    const qs = await d.query.questions.findMany({
      where: (q: any) => inArray(q.id, qIds),
    });
    const qById = new Map(qs.map((q: any) => [q.id, q]));

    // 批量取知识点标题
    const kpIds = [...new Set(qs.map((q: any) => q.knowledgePointId).filter(Boolean))];
    const kpList = kpIds.length
      ? await d.query.knowledgePoints.findMany({
          where: (k: any) => inArray(k.id, kpIds),
        })
      : [];
    const kpTitleById = new Map(kpList.map((k: any) => [k.id, k.title]));

    const correctCount = items.filter((it) => it.correct).length;
    const totalCount = items.length;

    // 已掌握 / 未掌握：按知识点标题去重
    const masteredSet = new Set<string>();
    const unmasteredSet = new Set<string>();
    for (const it of items) {
      const q = qById.get(Number(it.questionId));
      const title = q ? kpTitleById.get(q.knowledgePointId) : "";
      if (!title) continue;
      if (it.correct) masteredSet.add(title);
      else unmasteredSet.add(title);
    }
    const mastered = [...masteredSet];
    const unmastered = [...unmasteredSet];

    // 生成建议（LLM 失败时规则兜底）
    const suggestion = await generateReviewSuggestion(mastered, unmastered, forwardHeaders);

    const [report] = await d
      .insert(practiceReports)
      .values({
        totalCount,
        correctCount,
        masteredKps: mastered,
        unmasteredKps: unmastered,
        suggestion,
      })
      .returning();

    return NextResponse.json({
      id: report.id,
      totalCount,
      correctCount,
      accuracy: totalCount ? Math.round((correctCount / totalCount) * 100) : 0,
      masteredKps: mastered,
      unmasteredKps: unmastered,
      suggestion,
      createdAt: report.createdAt,
    });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "报告生成失败" },
      { status: 500 },
    );
  }
}

// 获取历史练习报告（归档小节，最新在前）
export async function GET() {
  try {
    const d = await db();
    const list = await d.query.practiceReports.findMany({
      orderBy: (r: any, { desc }: any) => [desc(r.createdAt)],
    });
    return NextResponse.json({
      reports: list.map((r: any) => ({
        id: r.id,
        totalCount: r.totalCount ?? 0,
        correctCount: r.correctCount ?? 0,
        accuracy:
          (r.totalCount ?? 0) > 0
            ? Math.round(((r.correctCount ?? 0) / r.totalCount) * 100)
            : 0,
        masteredKps: r.masteredKps ?? [],
        unmasteredKps: r.unmasteredKps ?? [],
        suggestion: r.suggestion ?? "",
        createdAt: r.createdAt,
      })),
    });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "读取失败" },
      { status: 500 },
    );
  }
}