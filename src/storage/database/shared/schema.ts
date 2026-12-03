import { pgTable, serial, text, integer, boolean, jsonb, timestamp } from "drizzle-orm/pg-core"

// 学习材料（上传的 PPT / 文本）
export const materials = pgTable("materials", {
	id: serial("id").primaryKey(),
	title: text("title").notNull(),
	content: text("content").notNull().default(""),
	fileUrl: text("file_url"),
	// 自动分类标签（如"高等数学"），上传解析后由 LLM 判定
	category: text("category"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
})

export type Material = typeof materials.$inferSelect
export type NewMaterial = typeof materials.$inferInsert

// 知识点（从材料中提取，可联网补充）
export const knowledgePoints = pgTable("knowledge_points", {
	id: serial("id").primaryKey(),
	materialId: integer("material_id").references(() => materials.id, { onDelete: "cascade" }),
	title: text("title").notNull(),
	content: text("content").notNull().default(""),
	// 联网补充的背景 / 易错点 / 延伸
	enrichment: text("enrichment").default(""),
	// 手动排序权重（越大越靠前，0=按默认顺序）
	sortOrder: integer("sort_order").notNull().default(0),
	createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
})

export type KnowledgePoint = typeof knowledgePoints.$inferSelect
export type NewKnowledgePoint = typeof knowledgePoints.$inferInsert

// 题目（填空 / 选择 / 判断）
export const questions = pgTable("questions", {
	id: serial("id").primaryKey(),
	knowledgePointId: integer("knowledge_point_id").references(() => knowledgePoints.id, { onDelete: "cascade" }),
	materialId: integer("material_id").references(() => materials.id, { onDelete: "cascade" }),
	// choice | fill | judgment
	type: text("type").notNull(),
	stem: text("stem").notNull(),
	// 选择题选项（有序数组）
	options: jsonb("options").$type<string[]>().default([]),
	// 正确答案：填空为文本，选择题为选项索引，判断为 true/false
	answer: text("answer").notNull(),
	explanation: text("explanation").default(""),
	createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
})

export type Question = typeof questions.$inferSelect
export type NewQuestion = typeof questions.$inferInsert

// 错题库
export const wrongQuestions = pgTable("wrong_questions", {
	id: serial("id").primaryKey(),
	questionId: integer("question_id").references(() => questions.id, { onDelete: "cascade" }),
	wrongAnswer: text("wrong_answer").notNull(),
	wrongTimes: integer("wrong_times").notNull().default(1),
	// 是否已掌握（滚复习答对后标记）
	mastered: boolean("mastered").notNull().default(false),
	lastWrongAt: timestamp("last_wrong_at", { withTimezone: true, mode: "string" }).defaultNow(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
})

export type WrongQuestion = typeof wrongQuestions.$inferSelect
export type NewWrongQuestion = typeof wrongQuestions.$inferInsert

// 练习报告（归档小结）：一次复习完成后的统计与建议
export const practiceReports = pgTable("practice_reports", {
	id: serial("id").primaryKey(),
	// 本次练习样本（题目 id -> 是否答对）
	totalCount: integer("total_count").notNull().default(0),
	correctCount: integer("correct_count").notNull().default(0),
	// 已掌握知识点标题列表
	masteredKps: jsonb("mastered_kps").$type<string[]>().default([]),
	// 未掌握知识点标题列表
	unmasteredKps: jsonb("unmastered_kps").$type<string[]>().default([]),
	// 建议的复习方向
	suggestion: text("suggestion").default(""),
	createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
})

export type PracticeReport = typeof practiceReports.$inferSelect
export type NewPracticeReport = typeof practiceReports.$inferInsert