import { createHash } from "crypto";
import { and, eq } from "drizzle-orm";
import type { Database } from "../db/connection";
import {
  caseAiAnalyses,
  type Case,
  type CaseAiAnalysis,
} from "../db/schema";
import {
  AIClientService,
  type CaseAnalysisResponse as AiCaseAnalysisResponse,
} from "./ai-client.service";
import {
  CaseService,
  type CaseAccessContext,
} from "./case.service";
import { logger } from "../utils/logger";

export type CaseAnalysisStateStatus =
  | "not_generated"
  | "pending"
  | "processing"
  | "ready"
  | "failed";

export interface CaseAnalysisUser {
  id: string;
  orgId: number;
}

export interface CaseAnalysisState {
  caseId: number;
  organizationId: number;
  languageCode: string;
  status: CaseAnalysisStateStatus;
  analysis: {
    summary: string;
    strengths: string[];
    weaknesses: string[];
    risks: string[];
    recommendations: string[];
    relevantRegulations: Array<{
      id: number;
      title: string;
      relevance: string;
    }>;
    suggestedStrategy?: string;
  } | null;
  confidence: number | null;
  generatedAt: Date | null;
  updatedAt: Date | null;
  method: string | null;
  errorCode: string | null;
  warnings: string[];
}

export class CaseAnalysisService {
  private aiClient?: AIClientService;
  private readonly caseService: CaseService;

  constructor(private readonly db: Database) {
    this.caseService = new CaseService(db);
  }

  private getAIClient(): AIClientService {
    if (!this.aiClient) {
      this.aiClient = new AIClientService();
    }
    return this.aiClient;
  }

  private parseJsonArray<T>(raw: string | null | undefined): T[] {
    if (!raw) {
      return [];
    }

    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }

  private normalizeWarnings(raw: string | null | undefined): string[] {
    return this.parseJsonArray<string>(raw).filter(
      (item): item is string => typeof item === "string"
    );
  }

  private getCaseContentHash(caseData: Case): string {
    return createHash("sha256")
      .update(
        JSON.stringify({
          title: caseData.title || "",
          description: caseData.description || "",
          caseType: caseData.caseType || "",
          status: caseData.status || "",
          courtJurisdiction: caseData.courtJurisdiction || "",
        }),
        "utf-8"
      )
      .digest("hex");
  }

  private emptyState(
    caseData: Case,
    languageCode: string
  ): CaseAnalysisState {
    return {
      caseId: caseData.id,
      organizationId: caseData.organizationId,
      languageCode,
      status: "not_generated",
      analysis: null,
      confidence: null,
      generatedAt: null,
      updatedAt: null,
      method: null,
      errorCode: null,
      warnings: [],
    };
  }

  private mapRowToState(row: CaseAiAnalysis): CaseAnalysisState {
    const summary = row.summary || "";
    const suggestedStrategy = row.suggestedStrategy || undefined;

    return {
      caseId: row.caseId,
      organizationId: row.organizationId,
      languageCode: row.languageCode,
      status: row.status,
      analysis:
        row.status === "ready"
          ? {
              summary,
              strengths: this.parseJsonArray<string>(row.strengthsJson),
              weaknesses: this.parseJsonArray<string>(row.weaknessesJson),
              risks: this.parseJsonArray<string>(row.risksJson),
              recommendations: this.parseJsonArray<string>(
                row.recommendationsJson
              ),
              relevantRegulations: this.parseJsonArray<{
                id: number;
                title: string;
                relevance: string;
              }>(row.relevantRegulationsJson),
              ...(suggestedStrategy ? { suggestedStrategy } : {}),
            }
          : null,
      confidence: row.status === "ready" ? row.confidence : null,
      generatedAt: row.status === "ready" ? row.updatedAt : null,
      updatedAt: row.updatedAt,
      method: row.method,
      errorCode: row.errorCode,
      warnings: this.normalizeWarnings(row.warningsJson),
    };
  }

  private normalizeAiResponse(raw: AiCaseAnalysisResponse): {
    summary: string;
    strengths: string[];
    weaknesses: string[];
    risks: string[];
    recommendations: string[];
    relevantRegulations: Array<{
      id: number;
      title: string;
      relevance: string;
    }>;
    suggestedStrategy?: string;
    confidence: number;
  } {
    const suggestedStrategy = raw.recommendedStrategy || undefined;
    const recommendations =
      Array.isArray(raw.recommendations) && raw.recommendations.length > 0
        ? raw.recommendations
        : suggestedStrategy
          ? [suggestedStrategy]
          : [];

    return {
      summary: raw.summary || "",
      strengths: Array.isArray(raw.strengths) ? raw.strengths : [],
      weaknesses: Array.isArray(raw.weaknesses) ? raw.weaknesses : [],
      risks: Array.isArray(raw.risks) ? raw.risks : [],
      recommendations,
      relevantRegulations: [],
      ...(suggestedStrategy ? { suggestedStrategy } : {}),
      confidence: raw.successProbability ?? 0.7,
    };
  }

  private async getVisibleCase(
    caseId: number,
    user: CaseAnalysisUser,
    access: CaseAccessContext
  ): Promise<Case> {
    return this.caseService.getCaseById(caseId, user.orgId, null, access);
  }

  async getLatestCaseAnalysis(input: {
    caseId: number;
    user: CaseAnalysisUser;
    access: CaseAccessContext;
    languageCode?: string;
  }): Promise<CaseAnalysisState> {
    const languageCode = (input.languageCode || "ar").toLowerCase();
    const caseData = await this.getVisibleCase(
      input.caseId,
      input.user,
      input.access
    );

    const row = await this.db.query.caseAiAnalyses.findFirst({
      where: and(
        eq(caseAiAnalyses.caseId, caseData.id),
        eq(caseAiAnalyses.languageCode, languageCode)
      ),
    });

    return row ? this.mapRowToState(row) : this.emptyState(caseData, languageCode);
  }

  async refreshCaseAnalysis(input: {
    caseId: number;
    user: CaseAnalysisUser;
    access: CaseAccessContext;
    force?: boolean;
    languageCode?: string;
  }): Promise<CaseAnalysisState> {
    const now = new Date();
    const languageCode = (input.languageCode || "ar").toLowerCase();
    const caseData = await this.getVisibleCase(
      input.caseId,
      input.user,
      input.access
    );
    const caseContentHash = this.getCaseContentHash(caseData);

    const existing = await this.db.query.caseAiAnalyses.findFirst({
      where: and(
        eq(caseAiAnalyses.caseId, caseData.id),
        eq(caseAiAnalyses.languageCode, languageCode)
      ),
    });

    if (
      existing &&
      !input.force &&
      existing.status === "ready" &&
      existing.caseContentHash === caseContentHash
    ) {
      return this.mapRowToState(existing);
    }

    const hadReadyAnalysis = existing?.status === "ready";
    let row = existing;
    if (row) {
      const [updated] = await this.db
        .update(caseAiAnalyses)
        .set({
          organizationId: caseData.organizationId,
          status: hadReadyAnalysis ? "ready" : "processing",
          ...(hadReadyAnalysis
            ? {}
            : {
                summary: null,
                strengthsJson: JSON.stringify([]),
                weaknessesJson: JSON.stringify([]),
                risksJson: JSON.stringify([]),
                recommendationsJson: JSON.stringify([]),
                relevantRegulationsJson: JSON.stringify([]),
                suggestedStrategy: null,
                confidence: 0,
                caseContentHash,
                method: null,
              }),
          errorCode: null,
          warningsJson: null,
          attemptCount: (row.attemptCount || 0) + 1,
          lastAttemptAt: now,
          triggeredByUserId: input.user.id,
          updatedAt: now,
        })
        .where(eq(caseAiAnalyses.id, row.id))
        .returning();
      row = updated;
    } else {
      const [created] = await this.db
        .insert(caseAiAnalyses)
        .values({
          caseId: caseData.id,
          organizationId: caseData.organizationId,
          languageCode,
          status: "processing",
          summary: null,
          strengthsJson: JSON.stringify([]),
          weaknessesJson: JSON.stringify([]),
          risksJson: JSON.stringify([]),
          recommendationsJson: JSON.stringify([]),
          relevantRegulationsJson: JSON.stringify([]),
          suggestedStrategy: null,
          confidence: 0,
          caseContentHash,
          method: null,
          errorCode: null,
          warningsJson: null,
          attemptCount: 1,
          lastAttemptAt: now,
          triggeredByUserId: input.user.id,
        })
        .returning();
      row = created;
    }

    try {
      const raw = await this.getAIClient().analyzeCase({
        title: caseData.title,
        description: caseData.description,
        caseType: caseData.caseType,
        status: caseData.status,
        courtJurisdiction: caseData.courtJurisdiction,
      });
      const normalized = this.normalizeAiResponse(raw);
      const readyAt = new Date();

      const [ready] = await this.db
        .update(caseAiAnalyses)
        .set({
          status: "ready",
          summary: normalized.summary,
          strengthsJson: JSON.stringify(normalized.strengths),
          weaknessesJson: JSON.stringify(normalized.weaknesses),
          risksJson: JSON.stringify(normalized.risks),
          recommendationsJson: JSON.stringify(normalized.recommendations),
          relevantRegulationsJson: JSON.stringify(
            normalized.relevantRegulations
          ),
          suggestedStrategy: normalized.suggestedStrategy || null,
          confidence: normalized.confidence,
          caseContentHash,
          method: "case_analysis_v1",
          errorCode: null,
          warningsJson: JSON.stringify([]),
          updatedAt: readyAt,
        })
        .where(eq(caseAiAnalyses.id, row.id))
        .returning();

      return this.mapRowToState(ready);
    } catch (error) {
      logger.error({ err: error, caseId: caseData.id }, "Case analysis failed");
      const failedAt = new Date();
      const failureWarning =
        error instanceof Error ? error.message : "Unknown AI service error";
      const [failed] = await this.db
        .update(caseAiAnalyses)
        .set(
          hadReadyAnalysis
            ? {
                status: "ready",
                errorCode: "case_analysis_service_error",
                warningsJson: JSON.stringify([failureWarning]),
                updatedAt: failedAt,
              }
            : {
                status: "failed",
                summary: null,
                strengthsJson: JSON.stringify([]),
                weaknessesJson: JSON.stringify([]),
                risksJson: JSON.stringify([]),
                recommendationsJson: JSON.stringify([]),
                relevantRegulationsJson: JSON.stringify([]),
                suggestedStrategy: null,
                confidence: 0,
                method: "case_analysis_v1",
                errorCode: "case_analysis_service_error",
                warningsJson: JSON.stringify([failureWarning]),
                updatedAt: failedAt,
              }
        )
        .where(eq(caseAiAnalyses.id, row.id))
        .returning();

      return this.mapRowToState(failed);
    }
  }
}
