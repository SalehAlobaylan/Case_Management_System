import { describe, expect, it, jest } from "@jest/globals";
import { createHash } from "crypto";
import { CaseAnalysisService } from "../case-analysis.service";

const USER = {
  id: "7f7a9697-d722-4db5-b871-4d557de3f5d2",
  orgId: 1,
};

const ACCESS = {
  userId: USER.id,
  effectivePermissions: new Set(["delegated.cases.viewAll"]),
  orgPrivacy: {
    documents: false,
    clients: false,
    teamDirectory: false,
    adminClosureRequired: false,
    restrictCaseVisibility: false,
  },
};

const CASE_ROW = {
  id: 12,
  organizationId: 1,
  caseNumber: "C-12",
  title: "Employment dispute",
  description: "Dismissal and unpaid wages",
  caseType: "labor",
  status: "open",
  clientInfo: null,
  assignedLawyerId: USER.id,
  clientId: null,
  courtJurisdiction: "Riyadh",
  filingDate: null,
  nextHearing: null,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-02T00:00:00.000Z"),
};

function caseHash(caseData = CASE_ROW) {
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

function analysisRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 4,
    caseId: CASE_ROW.id,
    organizationId: CASE_ROW.organizationId,
    languageCode: "ar",
    status: "ready",
    summary: "Saved summary",
    strengthsJson: JSON.stringify(["Strong timeline"]),
    weaknessesJson: JSON.stringify(["Missing witness statement"]),
    risksJson: JSON.stringify(["Delay risk"]),
    recommendationsJson: JSON.stringify(["Prepare payroll evidence"]),
    relevantRegulationsJson: JSON.stringify([]),
    suggestedStrategy: "Negotiate before hearing",
    confidence: 0.81,
    caseContentHash: caseHash(),
    method: "case_analysis_v1",
    errorCode: null,
    warningsJson: JSON.stringify([]),
    attemptCount: 1,
    lastAttemptAt: new Date("2026-01-03T00:00:00.000Z"),
    triggeredByUserId: USER.id,
    createdAt: new Date("2026-01-03T00:00:00.000Z"),
    updatedAt: new Date("2026-01-03T00:00:00.000Z"),
    ...overrides,
  };
}

function updateReturning(rows: unknown[]) {
  return jest.fn(() => ({
    set: jest.fn(() => ({
      where: jest.fn(() => ({
        returning: jest.fn(async () => [rows.shift()]),
      })),
    })),
  }));
}

function insertReturning(row: unknown) {
  return jest.fn(() => ({
    values: jest.fn(() => ({
      returning: jest.fn(async () => [row]),
    })),
  }));
}

describe("CaseAnalysisService", () => {
  it("returns not_generated when a visible case has no saved analysis", async () => {
    const db = {
      query: {
        cases: {
          findFirst: jest.fn().mockImplementation(async () => CASE_ROW),
        },
        caseAiAnalyses: {
          findFirst: jest.fn().mockImplementation(async () => null),
        },
      },
    };

    const service = new CaseAnalysisService(db as any);
    const result = await service.getLatestCaseAnalysis({
      caseId: CASE_ROW.id,
      user: USER,
      access: ACCESS,
      languageCode: "ar",
    });

    expect(result.status).toBe("not_generated");
    expect(result.analysis).toBeNull();
    expect(result.caseId).toBe(CASE_ROW.id);
  });

  it("returns a saved ready analysis without calling AI when hash matches and force=false", async () => {
    const update = jest.fn();
    const insert = jest.fn();
    const db = {
      query: {
        cases: {
          findFirst: jest.fn().mockImplementation(async () => CASE_ROW),
        },
        caseAiAnalyses: {
          findFirst: jest.fn().mockImplementation(async () => analysisRow()),
        },
      },
      update,
      insert,
    };

    const service = new CaseAnalysisService(db as any);
    (service as any).aiClient = {
      analyzeCase: jest.fn(),
    };

    const result = await service.refreshCaseAnalysis({
      caseId: CASE_ROW.id,
      user: USER,
      access: ACCESS,
      force: false,
      languageCode: "ar",
    });

    expect(result.status).toBe("ready");
    expect(result.analysis?.summary).toBe("Saved summary");
    expect((service as any).aiClient.analyzeCase).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it("generates and saves a new analysis when no saved row exists", async () => {
    const processing = analysisRow({
      id: 9,
      status: "processing",
      summary: null,
      confidence: 0,
      updatedAt: new Date("2026-01-04T00:00:00.000Z"),
    });
    const ready = analysisRow({
      id: 9,
      summary: "Fresh summary",
      strengthsJson: JSON.stringify(["Clear documents"]),
      confidence: 0.92,
      updatedAt: new Date("2026-01-04T00:01:00.000Z"),
    });
    const db = {
      query: {
        cases: {
          findFirst: jest.fn().mockImplementation(async () => CASE_ROW),
        },
        caseAiAnalyses: {
          findFirst: jest.fn().mockImplementation(async () => null),
        },
      },
      insert: insertReturning(processing),
      update: updateReturning([ready]),
    };

    const service = new CaseAnalysisService(db as any);
    (service as any).aiClient = {
      analyzeCase: jest.fn().mockImplementation(async () => ({
        summary: "Fresh summary",
        strengths: ["Clear documents"],
        weaknesses: [],
        risks: [],
        recommendations: ["File evidence"],
        recommendedStrategy: "File evidence",
        successProbability: 0.92,
        predictedTimeline: "2 months",
      })),
    };

    const result = await service.refreshCaseAnalysis({
      caseId: CASE_ROW.id,
      user: USER,
      access: ACCESS,
      force: false,
      languageCode: "ar",
    });

    expect(result.status).toBe("ready");
    expect(result.analysis?.summary).toBe("Fresh summary");
    expect(result.confidence).toBe(0.92);
    expect((service as any).aiClient.analyzeCase).toHaveBeenCalledTimes(1);
  });

  it("force regenerates and overwrites an existing ready analysis", async () => {
    const processing = analysisRow({
      status: "processing",
      summary: null,
      confidence: 0,
    });
    const ready = analysisRow({
      summary: "Forced summary",
      confidence: 0.67,
      updatedAt: new Date("2026-01-05T00:00:00.000Z"),
    });
    const db = {
      query: {
        cases: {
          findFirst: jest.fn().mockImplementation(async () => CASE_ROW),
        },
        caseAiAnalyses: {
          findFirst: jest.fn().mockImplementation(async () => analysisRow()),
        },
      },
      update: updateReturning([processing, ready]),
      insert: jest.fn(),
    };

    const service = new CaseAnalysisService(db as any);
    (service as any).aiClient = {
      analyzeCase: jest.fn().mockImplementation(async () => ({
        summary: "Forced summary",
        strengths: [],
        weaknesses: [],
        risks: [],
        recommendations: [],
        recommendedStrategy: "",
        successProbability: 0.67,
        predictedTimeline: "1 month",
      })),
    };

    const result = await service.refreshCaseAnalysis({
      caseId: CASE_ROW.id,
      user: USER,
      access: ACCESS,
      force: true,
      languageCode: "ar",
    });

    expect(result.analysis?.summary).toBe("Forced summary");
    expect((service as any).aiClient.analyzeCase).toHaveBeenCalledTimes(1);
    expect(db.update).toHaveBeenCalledTimes(2);
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("keeps the previous ready analysis when regeneration fails", async () => {
    const previous = analysisRow();
    const attempted = analysisRow({
      attemptCount: 2,
      lastAttemptAt: new Date("2026-01-06T00:00:00.000Z"),
    });
    const preserved = analysisRow({
      errorCode: "case_analysis_service_error",
      warningsJson: JSON.stringify(["AI unavailable"]),
      updatedAt: new Date("2026-01-06T00:01:00.000Z"),
    });
    const db = {
      query: {
        cases: {
          findFirst: jest.fn().mockImplementation(async () => CASE_ROW),
        },
        caseAiAnalyses: {
          findFirst: jest.fn().mockImplementation(async () => previous),
        },
      },
      update: updateReturning([attempted, preserved]),
      insert: jest.fn(),
    };

    const service = new CaseAnalysisService(db as any);
    (service as any).aiClient = {
      analyzeCase: jest.fn().mockImplementation(async () => {
        throw new Error("AI unavailable");
      }),
    };

    const result = await service.refreshCaseAnalysis({
      caseId: CASE_ROW.id,
      user: USER,
      access: ACCESS,
      force: true,
      languageCode: "ar",
    });

    expect(result.status).toBe("ready");
    expect(result.analysis?.summary).toBe("Saved summary");
    expect(result.errorCode).toBe("case_analysis_service_error");
    expect(result.warnings).toEqual(["AI unavailable"]);
    expect((service as any).aiClient.analyzeCase).toHaveBeenCalledTimes(1);
    expect(db.update).toHaveBeenCalledTimes(2);
    expect(db.insert).not.toHaveBeenCalled();
  });
});
