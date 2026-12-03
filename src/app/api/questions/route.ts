import { NextRequest, NextResponse } from "next/server";
import { HeaderUtils } from "coze-coding-dev-sdk";
import { db } from "@/lib/db";
import {
  questions,
  knowledgePoints,
  materials,
} from "@/storage/database/shared/schema";
import { generateQuestions, generateFallbackQuestions, enrichKnowledge, type QuestionType } from "@/lib/ai";
import { inArray } from "drizzle-orm";

// 生成题目：POST { type, count, knowledgePointId? } —— 从指定知识点或全部材料出题
export async function POST(request: NextRequest) {
  const forwardHeaders = HeaderUtils.extractForwardHeaders(request.headers);
  try {
    const body = await request.json();
    // 支持多题型：types 为数组；否则兼容单个 type
    const rawTypes: string[] = (() => {
      if (Array.isArray(body.types) && body.types.length > 0) return body.types;
      if (body.type) return [body.type];
      return ["choice"];
    })();
    // 去重、只保留合法题型
    const typeSet = new Set<QuestionType>();
    for (const t of rawTypes) {
      if (t === "choice" || t === "fill" || t === "judgment") typeSet.add(t);
    }
    const types: QuestionType[] = [...typeSet];
    if (types.length === 0) types.push("choice");

    const totalCount = Math.min(Math.max(parseInt(body.count) || 3, 1), 12);

    // 支持多知识点：knowledgePointIds 数组；否则兼容单个 knowledgePointId；再否则全选（取最近）
    const rawKpIds: (number | undefined)[] = (() => {
      if (Array.isArray(body.knowledgePointIds) && body.knowledgePointIds.length > 0) {
        return body.knowledgePointIds.map((x: any) => Number(x)).filter((n: number) => !Number.isNaN(n));
      }
      if (body.knowledgePointId) return [Number(body.knowledgePointId)];
      return [];
    })();
    const kpIds = [...new Set(rawKpIds.filter((n): n is number => typeof n === "number"))];

    const d = await db();

    // 1. 选定知识点文本（支持多个知识点合并出题）
    let knowledgeText = "";
    let knowledgeId: number | null = null;
    let materialId: number | null = null;

    if (kpIds.length > 0) {
      const kpList = await d.query.knowledgePoints.findMany({
        where: (k: any) => inArray(k.id, kpIds),
      });
      if (kpList.length === 0) {
        return NextResponse.json(
          { error: "指定的知识点不存在" },
          { status: 404 },
        );
      }
      knowledgeText = kpList.map((k: any) => k.content).join("\n\n");
      knowledgeId = kpList[0].id;
      materialId = kpList[0].materialId ?? null;
    } else {
      // 无指定：取最近一份知识点（或全部合并）
      const kps = await d.query.knowledgePoints.findMany({
        orderBy: (k: any, { desc }: any) => [desc(k.createdAt)],
        limit: 3,
      });
      if (kps.length === 0) {
        return NextResponse.json(
          { error: "还没有知识点，请先上传或粘贴学习内容。" },
          { status: 400 },
        );
      }
      knowledgeText = kps.map((k: any) => k.content).join("\n\n");
      knowledgeId = kps[0].id;
      materialId = kps[0].materialId ?? null;
    }

    // 2. 联网补充学习（可选增强）
    let enriched = "";
    try {
      const kp = knowledgeId
        ? await d.query.knowledgePoints.findFirst({
            where: (k: any, { eq }: any) => eq(k.id, Number(knowledgeId)),
          })
        : null;
      if (kp) {
        enriched = await enrichKnowledge(
          kp.title,
          kp.content,
          forwardHeaders,
        );
      }
    } catch {
      // 补充失败不影响出题
    }

    const promptText =
      knowledgeText + (enriched ? `\n\n【补充资料】\n${enriched}` : "");

    // 3. 出题并入库（LLM 优先，失败时降级为规则化出题，保证流程可用）
    // 多题型：把总题数均分到各题型，分别生成后合并
    const perTypeCount = Math.max(1, Math.floor(totalCount / types.length));
    const generatedAll: Awaited<ReturnType<typeof generateQuestions>> = [];

    for (const t of types) {
      let generated: Awaited<ReturnType<typeof generateQuestions>>;
      try {
        generated = await generateQuestions(promptText, t, perTypeCount, forwardHeaders);
      } catch {
        generated = generateFallbackQuestions(promptText, t, perTypeCount);
      }
      generatedAll.push(...generated);
    }

    // 若均分后题数不足期望，用主题型补足到 totalCount
    if (generatedAll.length < totalCount && types[0]) {
      const need = totalCount - generatedAll.length;
      try {
        const extra = await generateQuestions(promptText, types[0], need, forwardHeaders);
        generatedAll.push(...extra);
      } catch {
        generatedAll.push(...generateFallbackQuestions(promptText, types[0], need));
      }
    }

    if (!generatedAll.length) {
      return NextResponse.json({ error: "未能生成题目，请稍后重试" }, { status: 500 });
    }

    const saved = [];
    for (const g of generatedAll) {
      const [row] = await d
        .insert(questions)
        .values({
          knowledgePointId: knowledgeId,
          materialId,
          type: g.type,
          stem: g.stem,
          options: g.options ?? [],
          answer: g.answer,
          explanation: g.explanation,
        })
        .returning();
      saved.push(row);
    }

    return NextResponse.json({
      questions: saved.map((q) => ({
        id: q.id,
        type: q.type,
        stem: q.stem,
        options: (q.options ?? []) as string[],
      })),
    });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "出题失败" },
      { status: 500 },
    );
  }
}

// 获取题目详情（用于错题回顾）
export async function GET(request: NextRequest) {
  const id = new URL(request.url).searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "缺少题目ID" }, { status: 400 });
  }
  try {
    const d = await db();
    const q = await d.query.questions.findFirst({
      where: (q: any, { eq }: any) => eq(q.id, Number(id)),
    });
    if (!q) {
      return NextResponse.json({ error: "题目不存在" }, { status: 404 });
    }
    return NextResponse.json({
      id: q.id,
      type: q.type,
      stem: q.stem,
      options: (q.options ?? []) as string[],
      answer: q.answer,
      explanation: q.explanation,
    });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "读取失败" },
      { status: 500 },
    );
  }
}