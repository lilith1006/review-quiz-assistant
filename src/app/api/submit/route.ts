import { NextRequest, NextResponse } from "next/server";
import { HeaderUtils } from "coze-coding-dev-sdk";
import { db } from "@/lib/db";
import { questions, wrongQuestions } from "@/storage/database/shared/schema";
import { judgeAnswer } from "@/lib/ai";
import { eq } from "drizzle-orm";

// 提交答案：判分，答错自动写入错题库
export async function POST(request: NextRequest) {
  const forwardHeaders = HeaderUtils.extractForwardHeaders(request.headers);
  try {
    const { questionId, userAnswer } = await request.json();
    if (!questionId || userAnswer === undefined) {
      return NextResponse.json(
        { error: "缺少题目或答案" },
        { status: 400 },
      );
    }

    const d = await db();
    const q = await d.query.questions.findFirst({
      where: (q: any, { eq }: any) => eq(q.id, Number(questionId)),
    });
    if (!q) {
      return NextResponse.json({ error: "题目不存在" }, { status: 404 });
    }

    const userAnswerStr = String(userAnswer);
    const { correct, explanation } = await judgeAnswer(
      {
        type: q.type as "choice" | "fill" | "judgment",
        stem: q.stem,
        options: (q.options ?? []) as string[],
        answer: q.answer,
        explanation: q.explanation ?? "",
      },
      userAnswerStr,
      forwardHeaders,
    );

    // 答错 -> 写入/更新错题库
    if (!correct) {
      const exists = await d.query.wrongQuestions.findFirst({
        where: (w: any, { eq }: any) => eq(w.questionId, q.id),
      });
      if (exists) {
        await d
          .update(wrongQuestions)
          .set({
            wrongTimes: (exists.wrongTimes ?? 0) + 1,
            wrongAnswer: userAnswerStr as string,
            lastWrongAt: new Date().toISOString(),
            mastered: false,
          })
          .where(eq(wrongQuestions.id, exists.id));
      } else {
        await d.insert(wrongQuestions).values({
          questionId: q.id,
          wrongAnswer: userAnswerStr,
          wrongTimes: 1,
          mastered: false,
        });
      }
    }

    return NextResponse.json({
      correct,
      correctAnswer: q.answer,
      explanation: explanation || q.explanation,
      recorded: !correct,
    });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "判分失败" },
      { status: 500 },
    );
  }
}