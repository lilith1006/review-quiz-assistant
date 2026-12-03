import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { wrongQuestions, questions, knowledgePoints, materials } from "@/storage/database/shared/schema";
import { eq, desc, inArray } from "drizzle-orm";

// GET 错题库列表（未掌握优先，含题目详情、知识点与分类）
export async function GET() {
  try {
    const d = await db();
    const rows = await d.query.wrongQuestions.findMany({
      orderBy: (w: any, { asc, desc }: any) => [
        // 未掌握(false)优先展示，已掌握(true)沉底
        asc(w.mastered),
        desc(w.lastWrongAt),
      ],
    });

    // 批量取题目
    const result = [];
    for (const w of rows) {
      const q = w.questionId
        ? await d.query.questions.findFirst({
            where: (q: any, { eq }: any) => eq(q.id, Number(w.questionId)),
          })
        : null;
      // 题目 -> 知识点 -> 材料，取分类
      let kpTitle = "";
      let category = "未分类";
      if (q) {
        const kp = q.knowledgePointId
          ? await d.query.knowledgePoints.findFirst({
              where: (k: any, { eq }: any) => eq(k.id, Number(q.knowledgePointId)),
            })
          : null;
        if (kp) {
          kpTitle = kp.title || "";
          const mat = kp.materialId
            ? await d.query.materials.findFirst({
                where: (m: any, { eq }: any) => eq(m.id, Number(kp.materialId)),
              })
            : null;
          category = mat?.category || "未分类";
        }
      }
      result.push({
        wrongId: w.id,
        questionId: w.questionId,
        wrongTimes: w.wrongTimes ?? 1,
        mastered: w.mastered ?? false,
        lastWrongAt: w.lastWrongAt,
        kpTitle,
        category,
        question: q
          ? {
              id: q.id,
              type: q.type,
              stem: q.stem,
              options: (q.options ?? []) as string[],
              answer: q.answer,
              explanation: q.explanation,
            }
          : null,
      });
    }

    return NextResponse.json({ wrongQuestions: result });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "读取失败" },
      { status: 500 },
    );
  }
}

// POST 更新错题状态：滚动复习答对后标记掌握/移除；或重置为未掌握
export async function POST(request: NextRequest) {
  try {
    const { wrongId, mastered } = await request.json();
    if (!wrongId) {
      return NextResponse.json({ error: "缺少错题ID" }, { status: 400 });
    }
    const d = await db();
    const target = await d.query.wrongQuestions.findFirst({
      where: (w: any, { eq }: any) => eq(w.id, Number(wrongId)),
    });
    if (!target) {
      return NextResponse.json({ error: "错题不存在" }, { status: 404 });
    }
    await d
      .update(wrongQuestions)
      .set({ mastered: !!mastered })
      .where(eq(wrongQuestions.id, Number(wrongId)));
    return NextResponse.json({ ok: true, mastered: !!mastered });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "更新失败" },
      { status: 500 },
    );
  }
}

// DELETE 删除一条错题
export async function DELETE(request: NextRequest) {
  try {
    const { wrongId } = await request.json();
    if (!wrongId) {
      return NextResponse.json({ error: "缺少错题ID" }, { status: 400 });
    }
    const d = await db();
    await d.delete(wrongQuestions).where(eq(wrongQuestions.id, Number(wrongId)));
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "删除失败" },
      { status: 500 },
    );
  }
}