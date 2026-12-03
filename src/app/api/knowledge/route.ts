import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { knowledgePoints, materials } from "@/storage/database/shared/schema";
import { inArray, eq } from "drizzle-orm";

type MatInfo = { id: number; title: string; category: string | null; createdAt: string | null };

// 获取全部知识点（含所属材料与分类标签），供选择复习
// 排序规则：先按分类标签聚合，再按材料章节顺序排列（1.5 在 1.6 前），
// 同一材料内知识点优先按手动排序先生效，未设置则按原始顺序；
// 无法解析章节号的材料排到最后（按上传先后）。
export async function GET() {
  try {
    const d = await db();

    // 一次取回所有材料，建立 材料ID -> 材料 映射
    const mats = await d
      .select({ id: materials.id, title: materials.title, category: materials.category, createdAt: materials.createdAt })
      .from(materials);
    const matById = new Map<number, MatInfo>();
    for (const m of mats) matById.set(m.id, m);

    // 取全部知识点（保持原始顺序，未排序）
    const kps = await d.select().from(knowledgePoints);

    // 给每个材料计算排序键：[章, 节]；解析失败用 [极大值, 材料ID] 排最后
    const FALLBACK = 1_000_000_000;
    const matOrder = (matId: number | null): [number, number] => {
      if (matId == null) return [FALLBACK, FALLBACK];
      const m = matById.get(matId);
      const sec = m ? parseSection(m.title) : null;
      if (sec) return sec;
      return [FALLBACK, m?.id ?? FALLBACK];
    };

    // 排序：材料按章节升序（按章、节、材料ID 依次比较），同一材料内知识点按 sortOrder 优先，其次 id 升序
    const sorted = [...kps].sort((a, b) => {
      const oa = matOrder(a.materialId);
      const ob = matOrder(b.materialId);
      if (oa[0] !== ob[0]) return oa[0] - ob[0];
      if (oa[1] !== ob[1]) return oa[1] - ob[1];
      const soa = a.sortOrder ?? 0;
      const sob = b.sortOrder ?? 0;
      if (soa !== sob) return soa - sob;
      return a.id - b.id;
    });

    // 分类标签排序：未分类排最后，其余按首见顺序
    const categoryOrder = new Map<string, number>();
    let catIdx = 0;
    for (const k of sorted) {
      const cat = matById.get(k.materialId as number)?.category || "未分类";
      if (!categoryOrder.has(cat)) categoryOrder.set(cat, catIdx++);
    }

    const list = sorted.map((k) => ({
      id: k.id,
      title: k.title,
      content: k.content,
      enrichment: k.enrichment,
      materialId: k.materialId,
      materialTitle: matById.get(k.materialId as number)?.title || "",
      category: matById.get(k.materialId as number)?.category || "未分类",
    }));

    // 按分类聚合：groups [{ category, knowledgePoints: [] }]
    const groups: { category: string; knowledgePoints: typeof list }[] = [];
    const groupMap = new Map<string, typeof list>();
    for (const item of list) {
      if (!groupMap.has(item.category)) {
        groupMap.set(item.category, []);
        groups.push({ category: item.category, knowledgePoints: groupMap.get(item.category)! });
      }
      groupMap.get(item.category)!.push(item);
    }
    groups.sort((a, b) => (categoryOrder.get(a.category) ?? 999) - (categoryOrder.get(b.category) ?? 999));

    // 检测重复材料：标题完全相同的材料视为重复上传（保留 id 最小一份）
    const duplicateGroups = detectDuplicateMaterials(sorted, matById);

    return NextResponse.json({
      knowledgePoints: list,
      groups,
      duplicateGroups,
    });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "读取失败" },
      { status: 500 },
    );
  }
}

/**
 * 检测重复上传的材料。
 * 判定规则：材料标题（去空白/大小写后）完全相同，视为同一份材料被重复上传。
 * 只统计仍含知识点的材料；已删除全部知识点的"空壳材料"不参与重复判定，
 * 避免用户清空某份材料知识点后重传同标题材料时被误报。
 * 每组保留 id 最小的一份材料（连同其全部知识点），其余材料 id 以 duplicateIds 返回，
 * 以便整份删除多余材料及其所有知识点。
 */
function detectDuplicateMaterials(
  kps: typeof knowledgePoints.$inferSelect[],
  matById: Map<number, MatInfo>,
): { materialTitle: string; keepId: number; duplicateIds: number[] }[] {
  const norm = (s: string) =>
    (s || "").replace(/\s+/g, "").replace(/\.(ppt|pptx|pdf|doc|docx|txt|md)$/i, "").toLowerCase();

  // 统计每个材料还剩多少个知识点：没有知识点的材料视为空壳，跳过
  const kpCount = new Map<number, number>();
  for (const k of kps) {
    if (k.materialId == null) continue;
    kpCount.set(k.materialId, (kpCount.get(k.materialId) || 0) + 1);
  }

  // 按归一化材料名分组（仅统计仍含知识点的活跃材料）
  const matGroups = new Map<string, number[]>();
  for (const m of matById.values()) {
    if ((kpCount.get(m.id) || 0) === 0) continue;
    const key = norm(m.title);
    if (!key) continue;
    if (!matGroups.has(key)) matGroups.set(key, []);
    matGroups.get(key)!.push(m.id);
  }

  const result: { materialTitle: string; keepId: number; duplicateIds: number[] }[] = [];
  for (const [key, ids] of matGroups.entries()) {
    if (ids.length < 2) continue;
    const keepId = Math.min(...ids);
    const originalTitle = matById.get(keepId)?.title || key;
    result.push({
      materialTitle: originalTitle,
      keepId,
      duplicateIds: ids.filter((id) => id !== keepId),
    });
  }
  return result;
}

/**
 * 保存知识点手动排序。
 * body: { orderedIds: number[] } —— 按展示顺序排列的知识点 id 列表，
 * 这些知识点将按列表顺序获得 sortOrder 1..N；其余知识点保持原样。
 */
export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const ids: number[] = Array.isArray(body?.orderedIds)
      ? body.orderedIds.map(Number).filter((n: number) => !Number.isNaN(n) && n > 0)
      : [];
    if (ids.length === 0) {
      return NextResponse.json({ error: "参数错误：缺少 orderedIds" }, { status: 400 });
    }

    const d = await db();
    // 先重置这批要排序的知识点为 0（避免旧值干扰）
    await d
      .update(knowledgePoints)
      .set({ sortOrder: 0 })
      .where(inArray(knowledgePoints.id, ids));

    // 逐个按顺序设置 sortOrder（1..N）
    for (let i = 0; i < ids.length; i++) {
      await d
        .update(knowledgePoints)
        .set({ sortOrder: i + 1 })
        .where(eq(knowledgePoints.id, ids[i]));
    }

    return NextResponse.json({ updated: ids.length });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "保存排序失败" },
      { status: 500 },
    );
  }
}

/**
 * 删除重复上传的整份材料。
 * body: { toDeleteMaterialIds: number[] } —— 按 id 删除这些材料，
 * 级联删除其全部知识点、题目与错题。
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const ids: number[] = Array.isArray(body?.toDeleteMaterialIds)
      ? body.toDeleteMaterialIds
      : [];

    if (ids.length === 0) {
      return NextResponse.json({ deleted: 0, toDeleteIds: [] });
    }

    const d = await db();
    await d.delete(materials).where(inArray(materials.id, ids));

    return NextResponse.json({ deleted: ids.length, toDeleteIds: ids });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "删除失败" },
      { status: 500 },
    );
  }
}

/**
 * 删除知识点（支持单个或批量）。
 * body:
 *   - 兼容旧用法：{ knowledgePointId: number } —— 删除单个
 *   - 批量：{ knowledgePointIds: number[] } —— 一次性删除多个
 * 级联删除这些知识点的题目与错题。
 */
export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    let ids: number[];
    if (Array.isArray(body?.knowledgePointIds) && body.knowledgePointIds.length > 0) {
      ids = body.knowledgePointIds.map(Number).filter((n: number) => !Number.isNaN(n));
    } else if (body?.knowledgePointId) {
      ids = [Number(body.knowledgePointId)];
    } else {
      return NextResponse.json({ error: "参数错误：缺少知识点 ID" }, { status: 400 });
    }
    if (ids.length === 0) {
      return NextResponse.json({ error: "参数错误：缺少知识点 ID" }, { status: 400 });
    }
    const d = await db();
    await d.delete(knowledgePoints).where(inArray(knowledgePoints.id, ids));
    return NextResponse.json({ deleted: ids.length, ids });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "删除失败" },
      { status: 500 },
    );
  }
}

/**
 * 从材料标题/文件名解析章节号，返回 [章, 节]（如 "1.5" -> [1,5]，"D1_6..." -> [1,6]）。
 * 支持常见写法：
 *   "1.5" / "1.5节" / "第1章第5节" / "1-5" / "D1_6" / "1_6"
 * 解析不到返回 null。
 */
export function parseSection(title: string): [number, number] | null {
  const t = (title || "").replace(/\s+/g, "");
  if (!t) return null;

  // 形如 D1_6 / D1-6（同济教材常见"D1_6"表示课件节号）
  let m = t.match(/[Dd](\d+)[_\-\s.](\d+)/);
  if (m) return [parseInt(m[1], 10), parseInt(m[2], 10)];

  // 形如 第1章第5节 / 第1章 第5节
  m = t.match(/第(\d+)章.*?第(\d+)节/);
  if (m) return [parseInt(m[1], 10), parseInt(m[2], 10)];

  // 形如 1.5 / 1.5节 / 1-5
  m = t.match(/(\d+)[.．\-_](\d+)/);
  if (m) return [parseInt(m[1], 10), parseInt(m[2], 10)];

  // 形如 第5节（视为 [0, 5]）
  m = t.match(/第(\d+)节/);
  if (m) return [0, parseInt(m[1], 10)];

  // 形如 第1章（视为 [1, 0]）
  m = t.match(/第(\d+)章/);
  if (m) return [parseInt(m[1], 10), 0];

  return null;
}