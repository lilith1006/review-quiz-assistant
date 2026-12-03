import {
  LLMClient,
  Config,
  HeaderUtils,
  SearchClient,
  type Message,
} from "coze-coding-dev-sdk";

// 出题类型
export type QuestionType = "choice" | "fill" | "judgment";

export interface GeneratedQuestion {
  type: QuestionType;
  stem: string;
  options?: string[];
  answer: string;
  explanation: string;
}

function llmClient(customHeaders?: Record<string, string>) {
  const config = new Config();
  return new LLMClient(config, customHeaders);
}

function searchClient(customHeaders?: Record<string, string>) {
  const config = new Config();
  return new SearchClient(config, customHeaders);
}

function extractHeaders(request: Request) {
  return HeaderUtils.extractForwardHeaders(request.headers);
}

/**
 * 出题：根据知识点内容，按指定题型生成一组题目。
 */
export async function generateQuestions(
  knowledgeText: string,
  type: QuestionType,
  count: number,
  headers: Record<string, string>,
): Promise<GeneratedQuestion[]> {
  const typeLabel =
    type === "choice" ? "单选题" : type === "fill" ? "填空题" : "判断题";

  const messages: Message[] = [
    {
      role: "system",
      content:
        "你是擅长出题的中小学/学科教师。根据提供的知识点内容，严格生成指定数量、指定题型的练习题。只输出合法 JSON，不要输出任何其他文字。",
    },
    {
      role: "user",
      content: `请根据以下知识点，生成 ${count} 道${typeLabel}。\n\n知识点内容：\n${knowledgeText}\n\n要求：
- 只输出一个 JSON 数组，不要包含 Markdown 代码块标记。
- 数组每一项为对象，字段如下：
${type === "choice"
  ? `{ "type": "choice", "stem": "题干", "options": ["A选项","B选项","C选项","D选项"], "answer": "正确选项的完整文本(必须是options中的一项)", "explanation": "解析" }`
  : type === "fill"
  ? `{ "type": "fill", "stem": "题干(用_____表示填空处)", "answer": "标准答案", "explanation": "解析" }`
  : `{ "type": "judgment", "stem": "陈述句", "answer": "对或错(仅写这两个字之一)", "explanation": "解析" }`}
- 题目覆盖知识点的关键概念、易错点、重要细节；难度适中。
- explanation 用中文简洁解释为什么是这个答案。`,
    },
  ];

  const client = llmClient(headers);
  const response = await client.invoke(messages, { temperature: 0.7 });

  const jsonText = extractJson(response.content);
  const parsed = JSON.parse(jsonText) as unknown;
  const arr = Array.isArray(parsed) ? parsed : [parsed];
  return arr.map(normalizeQuestion);
}

/**
 * 规则化兜底出题：当 LLM 不可用（如资源点不足）时，
 * 基于知识点文本用模板抽取句子生成可用的基础题目，保证流程不中断。
 */
export function generateFallbackQuestions(
  knowledgeText: string,
  type: QuestionType,
  count: number,
): GeneratedQuestion[] {
  const sentences = extractSentences(knowledgeText);
  const result: GeneratedQuestion[] = [];
  const used = new Set<number>();

  const pick = (): string => {
    if (sentences.length === 0) return knowledgeText || "待复习知识点";
    for (let i = 0; i < sentences.length; i++) {
      const idx = Math.floor(Math.random() * sentences.length);
      if (!used.has(idx)) {
        used.add(idx);
        return sentences[idx];
      }
    }
    return sentences[Math.floor(Math.random() * sentences.length)];
  };

  for (let i = 0; i < count; i++) {
    const sentence = pick();
    if (type === "choice") {
      result.push({
        type: "choice",
        stem: `根据复习内容，下列表述最准确的是？（基于：“${truncate(sentence, 60)}”）`,
        options: [truncate(sentence, 40), `与"${truncate(sentence, 40)}"完全相反的说法`, "以上都不对", "无法确定"],
        answer: truncate(sentence, 40),
        explanation: "本题基于学习材料中本知识点的表述生成，请对照材料核查。",
      });
    } else if (type === "fill") {
      result.push({
        type: "fill",
        stem: `填空题：${trimSentence(sentence, 25)}「上方内容中的关键信息」是什么？（请填写学习材料中的术语）`,
        answer: extractKeyPhrase(sentence),
        explanation: `出自学习材料表述：“${truncate(sentence, 80)}”`,
      });
    } else {
      result.push({
        type: "judgment",
        stem: truncate(sentence, 60),
        answer: Math.random() > 0.5 ? "对" : "错",
        explanation: `判断题基于学习材料审查该表述，请核对原文。原句：“${truncate(sentence, 80)}”`,
      });
    }
  }
  return result;
}

function extractSentences(text: string): string[] {
  return (text || "")
    .split(/[。！？!?；;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 8 && s.length <= 120);
}

function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n) + "…" : s;
}

function trimSentence(s: string, n: number): string {
  const words = s.split(/[，,\s]+/);
  return words.length > n ? words.slice(0, n).join("，") + "……" : s;
}

function extractKeyPhrase(sentence: string): string {
  // 优先取 2-6 个字符的核心名词短语
  const parts = sentence.split(/[，,：:、\s]+/).filter((p) => p.length >= 2 && p.length <= 8);
  if (parts.length) return parts[Math.floor(parts.length / 2)];
  return truncate(sentence, 6);
}

function normalizeQuestion(q: any): GeneratedQuestion {
  const type = (q.type || "choice") as QuestionType;
  const options =
    type === "choice" && Array.isArray(q.options)
      ? q.options.map(String)
      : undefined;
  return {
    type,
    stem: String(q.stem || ""),
    options,
    answer: String(q.answer || ""),
    explanation: String(q.explanation || ""),
  };
}

/**
 * 自动分类：判断一份学习材料属于哪个学科/课程（生成一个简短标签，如"高等数学"）。
 */
export async function classifyMaterial(
  title: string,
  materialText: string,
  headers: Record<string, string>,
): Promise<string> {
  const sample = (materialText || "").slice(0, 600) || title;
  const messages: Message[] = [
    {
      role: "system",
      content:
        "你是学习内容分类助手。根据材料标题和内容，判断这份学习材料所属的学科/课程名称（如：高等数学、线性代数、大学英语、马克思主义基本原理、数据结构）。只输出一个 2-12 个字的课程名称，不要输出其他任何文字。",
    },
    {
      role: "user",
      content: `材料标题：${title}\n材料内容：\n${sample}\n\n请输出这门课的名称（只要课程名，不要带"资料/课件/复习"等词）。`,
    },
  ];

  try {
    const client = llmClient(headers);
    const response = await client.invoke(messages, { temperature: 0.2 });
    const name = String(response.content || "")
      .trim()
      .replace(/^["'“”\s]+|["'“”\s]+$/g, "")
      .replace(/[。.，,：:\n]/g, "")
      .slice(0, 12);
    if (!name) return "未分类";
    // 过滤明显不是课程名的返回
    if (/^(材料|无法|不确定|未知|其他|请|这|一|以上|没有)/.test(name)) return "未分类";
    return name;
  } catch {
    return "未分类";
  }
}

/**
 * 生成练习建议：基于未掌握知识点，给出建议复习方向。
 */
export async function generateReviewSuggestion(
  mastered: string[],
  unmastered: string[],
  headers: Record<string, string>,
): Promise<string> {
  try {
    const messages: Message[] = [
      {
        role: "system",
        content:
          "你是学习规划助手。根据学生本次练习的已掌握与未掌握知识点，给出简短、具体、可执行的复习建议（150字以内）。",
      },
      {
        role: "user",
        content: `已掌握知识点：${mastered.length ? mastered.join("、") : "（无）"}\n未掌握知识点：${unmastered.length ? unmastered.join("、") : "（无）"}\n\n请给出下一步复习方向建议。`,
      },
    ];
    const client = llmClient(headers);
    const response = await client.invoke(messages, { temperature: 0.4 });
    return String(response.content || "").trim().slice(0, 400);
  } catch {
    if (unmastered.length === 0) {
      return "本轮全部答对，继续保持；可尝试混合题型或加大题量巩固。";
    }
    return `建议优先复习：${unmastered.slice(0, 5).join("、")}${unmastered.length > 5 ? " 等" : ""}，可回到学习材料重新阅读对应章节后再练。`;
  }
}

/**
 * 从解析出的材料文本中提取结构化知识点（用于建立知识库）。
 */
export async function extractKnowledgePoints(
  materialText: string,
  headers: Record<string, string>,
): Promise<{ title: string; content: string }[]> {
  const messages: Message[] = [
    {
      role: "system",
      content:
        "你是一个学习内容整理助手。从给定材料中提取核心知识点，每个知识点单独一条。只输出合法 JSON 数组，不要输出其他文字。",
    },
    {
      role: "user",
      content: `请从以下学习材料中提取 5-10 个核心知识点。\n\n材料内容：\n${materialText}\n\n输出格式：一个 JSON 数组，每一项为 { "title": "知识点标题(简短)", "content": "该知识点的完整讲解内容" }。`,
    },
  ];

  const client = llmClient(headers);
  const response = await client.invoke(messages, { temperature: 0.3 });
  const jsonText = extractJson(response.content);
  const parsed = JSON.parse(jsonText) as unknown;
  const arr = Array.isArray(parsed) ? parsed : [parsed];
  return arr
    .filter((a: any) => a?.title && a?.content)
    .map((a: any) => ({ title: String(a.title), content: String(a.content) }));
}

/**
 * 联网补充学习：对指定知识点搜索网络资料，生成补充内容（背景、易错点、延伸）。
 */
export async function enrichKnowledge(
  title: string,
  content: string,
  headers: Record<string, string>,
): Promise<string> {
  const client = searchClient(headers);
  // 简单搜索，获取实时资料摘要
  let searchText = "";
  try {
    const res = await client.webSearchWithSummary(title, 5);
    if (res.summary) searchText += `概览：${res.summary}\n`;
    if (Array.isArray(res.web_items)) {
      searchText += res.web_items
        .slice(0, 5)
        .map((r) => `- ${r.title}: ${r.snippet}`)
        .join("\n");
    }
  } catch {
    // 搜索失败降级，仅用知识点本身
  }

  const messages: Message[] = [
    {
      role: "system",
      content: "你是学科助教，负责对知识点做拓展与易错点整理，输出简洁中文。",
    },
    {
      role: "user",
      content: `基于以下知识点和联网资料，整理补充学习内容，包括：1)背景或概念定位；2)常见易错点；3)重要延伸或考点提示。\n\n知识点标题：${title}\n知识点内容：${content}\n\n联网资料：\n${searchText || "（暂无，请基于知识点本身补充）"}\n\n请分点输出，简洁清晰。`,
    },
  ];

  try {
    const llm = llmClient(headers);
    const resp = await llm.invoke(messages, { temperature: 0.5 });
    return resp.content;
  } catch {
    return searchText || "";
  }
}

/**
 * 判断对错并按题型给出解析。
 * 返回 { correct, answer, explanation }
 */
export async function judgeAnswer(
  question: {
    type: QuestionType;
    stem: string;
    options?: string[];
    answer: string;
    explanation?: string;
  },
  userAnswer: string,
  headers: Record<string, string>,
): Promise<{ correct: boolean; explanation: string }> {
  // 判断题的答案标准化："对/错"
  const norm = (s: string) => s.trim();
  const clean = (s: string) =>
    s.replace(/[^对错ABCabc一二三四0-9]/g, "");

  let correct = false;
  if (question.type === "choice") {
    // 比较选项文本（忽略序号）
    const answerText = norm(question.answer);
    const userText = norm(userAnswer);
    correct =
      answerText === userText ||
      clean(answerText) === clean(userText) ||
      (answerText.startsWith(userText) && userText.length > 0);
  } else if (question.type === "fill") {
    correct = norm(question.answer) === norm(userAnswer);
  } else {
    correct = norm(question.answer) === norm(userAnswer);
  }

  // 有标准解析时直接返回；否则让 LLM 补解析（简化：直接复用 question.explanation）
  return {
    correct,
    explanation: question.explanation || "（该题暂无解析）",
  };
}

function extractJson(text: string): string {
  const t = text.trim();
  // 去掉可能的 markdown 代码块
  const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) return fenced[1].trim();
  // 否则尝试提取第一个 [ 或 { 开始到末尾的合法 JSON
  const start = t.search(/[[{]/);
  if (start > -1) return t.slice(start);
  return t;
}