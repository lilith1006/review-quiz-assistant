import { NextRequest, NextResponse } from "next/server";
import {
  S3Storage,
  FetchClient,
  Config,
  HeaderUtils,
} from "coze-coding-dev-sdk";
import { db } from "@/lib/db";
import { materials, knowledgePoints } from "@/storage/database/shared/schema";
import { extractKnowledgePoints, classifyMaterial } from "@/lib/ai";
import { eq, or, isNull } from "drizzle-orm";

// PPT/文档上传并解析，提取知识点，支持直接粘贴文本
export async function POST(request: NextRequest) {
  const forwardHeaders = HeaderUtils.extractForwardHeaders(request.headers);
  try {
    const form = await request.formData();
    const file = form.get("file") as File | null;
    const title = (form.get("title") as string) || file?.name || "未命名材料";
    const rawText = (form.get("text") as string) || "";

    let parsedText = rawText || "";
    let fileUrl = "";

    // 1. 有文件时：上传S3 -> fetch-url 解析
    if (file && file.size > 0) {
      // 部署环境单文件上限 16MB，提前拦截避免网关断连（浏览器表现为 NetworkError）
      if (file.size > 16 * 1024 * 1024) {
        return NextResponse.json(
          {
            error: `文件 ${(file.size / 1024 / 1024).toFixed(1)}MB 超过平台 16MB 上传上限。请压缩文件后重试，或直接粘贴文本内容。`,
          },
          { status: 413 },
        );
      }
      const bytes = Buffer.from(await file.arrayBuffer());
      const storage = new S3Storage({ region: "cn-beijing" });
      const safeName = sanitizeFileName(file.name);
      const key = await storage.uploadFile({
        fileContent: bytes,
        fileName: `materials/${safeName}_${Date.now()}`,
        contentType: file.type || "application/octet-stream",
      });
      // 存 key 稍后生成 URL（fetch 需要立即用，生成长有效 URL）
      const url = (await storage.generatePresignedUrl({
        key,
        expireTime: 3600,
      })) as string;
      fileUrl = key;

      // 用 fetch-url 解析文档
      let parseError = "";
      let hasImageOnly = false;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const fetchClient = new FetchClient(new Config(), forwardHeaders);
          const res = await fetchClient.fetch(url);
          if (res && Array.isArray(res.content)) {
            // 检测是否为“纯图片型”文档：有内容但只有图片/无有效文本
            const hasText = res.content.some((c) => c.type === "text" && c?.text);
            const hasAny = res.content.length > 0;
            if (!hasText && hasAny) hasImageOnly = true;
            if (hasText) {
              parsedText = mergePPTText(
                res.content
                  .filter((c) => c.type === "text" && c?.text)
                  .map((c) => c?.text || ""),
              );
            }
          }
          if (parsedText) break; // 拿到有效文本即成功
        } catch (e: any) {
          parseError = e?.message || "解析异常";
        }
        // 重试前短暂等待（缩短等待，降低整链路耗时，网关对长连接有超时限制）
        if (attempt < 2) await sleep(300 + attempt * 200);
      }

      if (!parsedText) {
        // 区分“纯图片型”与一般解析失败，给用户更明确的提示
        const hint = hasImageOnly
          ? "这份 PPT 可能是纯图片型（文字以图片形式存在，无可提取文本），无法自动识别。请直接把 PPT 里的文字复制粘贴到输入框，或改用文本型 PPT 上传。"
          : "PPT 解析失败，请确认文件格式正确（支持 ppt/pptx/pdf），或直接粘贴文本内容。";
        return NextResponse.json(
          {
            error: hint + "（" +
              (parseError || "多次尝试均未提取到有效文字") +
              "）",
          },
          { status: 422 },
        );
      }
    }

    if (!parsedText && !title) {
      return NextResponse.json(
        { error: "请上传文件或粘贴学习内容。" },
        { status: 400 },
      );
    }

    // 2. 入库材料（先存，等分类后更新）
    const d = await db();
    const [mat] = await d
      .insert(materials)
      .values({ title, content: parsedText, fileUrl: fileUrl || null })
      .returning();

    // 2.1 自动分类 + 3. 用 LLM 提取知识点（二者互不依赖，并行执行以缩短总耗时）
    let category: string = "未分类";
    let points: { title: string; content: string }[] = [];
    try {
      [category, points] = await Promise.all([
        classifyMaterial(title, parsedText || title, forwardHeaders).catch(
          () => "未分类",
        ),
        extractKnowledgePoints(parsedText || title, forwardHeaders).catch(() => [
          { title, content: parsedText || title },
        ]),
      ]);
    } catch {
      // 理论不可达（上面都已兜底），防御性保留
    }
    await d.update(materials).set({ category }).where(eq(materials.id, mat.id));

    // 4. 入库知识点
    for (const p of points) {
      await d.insert(knowledgePoints).values({
        materialId: mat.id,
        title: p.title,
        content: p.content,
      });
    }

    return NextResponse.json({
      id: mat.id,
      title: mat.title,
      category,
      knowledgePointCount: points.length,
      knowledgePoints: points,
    });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "材料处理失败" },
      { status: 500 },
    );
  }
}

function sanitizeFileName(name: string) {
  return (
    name.replace(/[^a-zA-Z0-9._\-/]/g, "_").replace(/^\/+|\/+$/g, "") || "file"
  );
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * 智能合并 PPT 解析出的文本块。
 * .pptx 解析结果通常完整，直接按换行拼接；
 * .ppt 旧格式解析结果常被拆成碎片（公式/符号分裂），这里做噪声过滤后再拼接。
 */
function mergePPTText(blocks: string[]): string {
  if (!blocks.length) return "";
  const cleaned = blocks
    .map((b) => (b || "").replace(/\s+/g, " ").trim())
    .filter((b) => b.length > 0);

  // 如果整体看起来像一份较完整文档（存在较长的整句），直接拼接
  const longPieces = cleaned.filter((b) => b.length >= 15);
  if (longPieces.length >= 5) {
    return cleaned.join("\n");
  }

  // 否则多为碎片：合并过短且相邻的块，尽量拼回完整句子
  const merged: string[] = [];
  for (const piece of cleaned) {
    if (merged.length && merged[merged.length - 1].length + piece.length < 80) {
      merged[merged.length - 1] += (merged[merged.length - 1].endsWith("。") || merged[merged.length - 1].endsWith(".") ? "\n" : " ") + piece;
    } else {
      merged.push(piece);
    }
  }
  return merged.join("\n");
}

// 获取材料列表（含知识点）
export async function GET() {
  try {
    const d = await db();
    const list = await d.query.materials.findMany({
      orderBy: (m: any, { desc }: any) => [desc(m.createdAt)],
    });
    return NextResponse.json({ materials: list });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "读取失败" },
      { status: 500 },
    );
  }
}

/**
 * 重命名分类标签：把指定 oldCategory 分类下的所有材料改为 newCategory。
 * body: { oldCategory: string, newCategory: string }
 */
export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const oldCategory = String(body?.oldCategory || "").trim();
    const newCategory = String(body?.newCategory || "").trim();
    if (!oldCategory || !newCategory) {
      return NextResponse.json(
        { error: "参数错误：需要 oldCategory 与 newCategory" },
        { status: 400 },
      );
    }
    if (oldCategory === newCategory) {
      return NextResponse.json({ updated: 0, oldCategory, newCategory });
    }
    const d = await db();
    // 前端把空值/NULL 统一展示为"未分类"，重命名时需要一并匹配这些记录
    let result;
    if (oldCategory === "未分类") {
      result = await d
        .update(materials)
        .set({ category: newCategory })
        .where(
          or(
            isNull(materials.category),
            eq(materials.category, ""),
            eq(materials.category, "未分类"),
          ),
        );
    } else {
      result = await d
        .update(materials)
        .set({ category: newCategory })
        .where(eq(materials.category, oldCategory));
    }
    return NextResponse.json({
      updated: result?.rowCount ?? 0,
      oldCategory,
      newCategory,
    });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "重命名失败" },
      { status: 500 },
    );
  }
}

export async function DELETE(request: NextRequest) {
  const { id } = await request.json();
  try {
    const d = await db();
    await d.delete(materials).where(eq(materials.id, id));
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "删除失败" },
      { status: 500 },
    );
  }
}