import {
  index,
  integer,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { cases } from "./cases";
import { organizations } from "./organizations";
import { users } from "./users";

export const caseAiAnalysisStatusEnum = [
  "pending",
  "processing",
  "ready",
  "failed",
] as const;

export const caseAiAnalyses = pgTable(
  "case_ai_analyses",
  {
    id: serial("id").primaryKey(),
    caseId: integer("case_id")
      .references(() => cases.id, { onDelete: "cascade" })
      .notNull(),
    organizationId: integer("organization_id")
      .references(() => organizations.id, { onDelete: "cascade" })
      .notNull(),
    languageCode: varchar("language_code", { length: 8 })
      .default("ar")
      .notNull(),
    status: varchar("status", { length: 50 })
      .$type<(typeof caseAiAnalysisStatusEnum)[number]>()
      .default("pending")
      .notNull(),
    summary: text("summary"),
    strengthsJson: text("strengths_json").default("[]").notNull(),
    weaknessesJson: text("weaknesses_json").default("[]").notNull(),
    risksJson: text("risks_json").default("[]").notNull(),
    recommendationsJson: text("recommendations_json").default("[]").notNull(),
    relevantRegulationsJson: text("relevant_regulations_json")
      .default("[]")
      .notNull(),
    suggestedStrategy: text("suggested_strategy"),
    confidence: real("confidence").default(0).notNull(),
    caseContentHash: varchar("case_content_hash", { length: 64 }),
    method: varchar("method", { length: 120 }),
    errorCode: varchar("error_code", { length: 120 }),
    warningsJson: text("warnings_json"),
    attemptCount: integer("attempt_count").default(0).notNull(),
    lastAttemptAt: timestamp("last_attempt_at"),
    triggeredByUserId: uuid("triggered_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => ({
    caseLanguageUnique: uniqueIndex("case_ai_analyses_case_lang_uidx").on(
      table.caseId,
      table.languageCode
    ),
    orgStatusUpdatedIdx: index("case_ai_analyses_org_status_updated_idx").on(
      table.organizationId,
      table.status,
      table.updatedAt
    ),
  })
);

export const caseAiAnalysesRelations = relations(
  caseAiAnalyses,
  ({ one }) => ({
    case: one(cases, {
      fields: [caseAiAnalyses.caseId],
      references: [cases.id],
    }),
    organization: one(organizations, {
      fields: [caseAiAnalyses.organizationId],
      references: [organizations.id],
    }),
    triggeredByUser: one(users, {
      fields: [caseAiAnalyses.triggeredByUserId],
      references: [users.id],
    }),
  })
);

export type CaseAiAnalysis = typeof caseAiAnalyses.$inferSelect;
export type NewCaseAiAnalysis = typeof caseAiAnalyses.$inferInsert;
export type CaseAiAnalysisStatus =
  (typeof caseAiAnalysisStatusEnum)[number];
