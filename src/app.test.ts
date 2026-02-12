import { parseWorkflowDefinitions, aggregateJobDurations, main } from "./app";
import * as path from "path";

// Mock the runAnalyzer module since it's tested in runAnalyzer.test.ts
jest.mock("./runAnalyzer", () => ({
  parseRunHistory: jest.fn(),
  analyzeJobPerformance: jest.fn(),
  aggregateByRepo: jest.fn(),
}));

// Mock the feedbackAnalyzer module since it's tested in feedbackAnalyzer.test.ts
jest.mock("./feedbackAnalyzer", () => ({
  parseDeveloperFeedback: jest.fn(),
  analyzeFeedbackPatterns: jest.fn(),
  correlateFeedbackWithRuns: jest.fn(),
}));

import {
  parseRunHistory,
  analyzeJobPerformance,
  aggregateByRepo,
} from "./runAnalyzer";

import {
  parseDeveloperFeedback,
  analyzeFeedbackPatterns,
  correlateFeedbackWithRuns,
} from "./feedbackAnalyzer";

describe("Workflow Parser", () => {
  // Note: These tests focus on workflow definition parsing.
  // Run history analysis is tested in runAnalyzer.test.ts
  const sampleWorkflowData = {
    workflows: [
      {
        repo: "bloomerang/donor-crm",
        workflow: "ci.yml",
        jobs: [
          { name: "lint", avg_duration_sec: 45 },
          { name: "typecheck", avg_duration_sec: 62 },
          { name: "unit-tests", avg_duration_sec: 195 },
        ],
      },
      {
        repo: "bloomerang/giving-api",
        workflow: "ci.yml",
        jobs: [
          { name: "lint", avg_duration_sec: 38 },
          { name: "unit-tests", avg_duration_sec: 140 },
        ],
      },
    ],
  };

  describe("parseWorkflowDefinitions", () => {
    it("should read and parse the workflow-definitions.json file", () => {
      const result = parseWorkflowDefinitions(
        path.join(__dirname, "../data/workflow-definitions.json"),
      );
      expect(result).toHaveProperty("workflows");
      expect(Array.isArray(result.workflows)).toBe(true);
    });

    it("should throw an error if file does not exist", () => {
      expect(() => parseWorkflowDefinitions("nonexistent.json")).toThrow();
    });

    it("should parse valid JSON structure", () => {
      const result = parseWorkflowDefinitions(
        path.join(__dirname, "../data/workflow-definitions.json"),
      );
      expect(result.workflows.length).toBeGreaterThan(0);
      expect(result.workflows[0]).toHaveProperty("repo");
      expect(result.workflows[0]).toHaveProperty("workflow");
      expect(result.workflows[0]).toHaveProperty("jobs");
    });
  });

  describe("aggregateJobDurations", () => {
    it("should aggregate average durations for each unique job name", () => {
      const result = aggregateJobDurations(sampleWorkflowData);

      expect(result).toHaveProperty("lint");
      expect(result).toHaveProperty("typecheck");
      expect(result).toHaveProperty("unit-tests");
    });

    it("should calculate correct average for jobs appearing in multiple repos", () => {
      const result = aggregateJobDurations(sampleWorkflowData);

      // lint appears in 2 repos: 45 and 38, average = 41.5
      expect(result.lint.avgDuration).toBe(41.5);
      expect(result.lint.count).toBe(2);
    });

    it("should calculate correct average for jobs appearing once", () => {
      const result = aggregateJobDurations(sampleWorkflowData);

      // typecheck appears in 1 repo: 62
      expect(result.typecheck.avgDuration).toBe(62);
      expect(result.typecheck.count).toBe(1);
    });

    it("should track minimum and maximum durations", () => {
      const result = aggregateJobDurations(sampleWorkflowData);

      expect(result.lint.minDuration).toBe(38);
      expect(result.lint.maxDuration).toBe(45);
    });

    it("should list all repos where each job appears", () => {
      const result = aggregateJobDurations(sampleWorkflowData);

      expect(result.lint.repos).toContain("bloomerang/donor-crm");
      expect(result.lint.repos).toContain("bloomerang/giving-api");
      expect(result.lint.repos).toHaveLength(2);

      expect(result.typecheck.repos).toContain("bloomerang/donor-crm");
      expect(result.typecheck.repos).toHaveLength(1);
    });

    it("should handle empty workflows array", () => {
      const result = aggregateJobDurations({ workflows: [] });
      expect(result).toEqual({});
    });

    it("should handle workflows with no jobs", () => {
      const data = {
        workflows: [{ repo: "test/repo", workflow: "ci.yml", jobs: [] }],
      };
      const result = aggregateJobDurations(data);
      expect(result).toEqual({});
    });
  });

  describe("main", () => {
    let consoleLogSpy: jest.SpyInstance;
    let consoleErrorSpy: jest.SpyInstance;
    let processExitSpy: jest.SpyInstance;

    const mockRunHistory = {
      runs: [
        {
          id: "run-001",
          repo: "bloomerang/donor-crm",
          branch: "main",
          trigger: "pull_request",
          actor: "alice",
          started_at: "2026-01-08T09:12:00Z",
          jobs: [
            { name: "lint", status: "success" as const, duration_sec: 42 },
          ],
        },
      ],
    };

    const mockRepoStats = {
      "bloomerang/donor-crm": {
        repo: "bloomerang/donor-crm",
        totalRuns: 5,
        successRate: 95.5,
        totalDuration: 500,
        avgRunDuration: 100,
        slowestJob: "e2e-tests",
        slowestJobDuration: 540,
      },
    };

    const mockAnalysis = {
      jobStats: [
        {
          jobName: "lint",
          totalRuns: 10,
          successCount: 10,
          failureCount: 0,
          skippedCount: 0,
          successRate: 100,
          avgDuration: 40,
          minDuration: 35,
          maxDuration: 45,
          failureMessages: [],
        },
      ],
      flakyTests: [],
      repoStats: [],
    };

    const mockFeedback = {
      feedback: [
        {
          author: "alice",
          team: "Team A",
          comment: "The e2e tests are flaky",
        },
      ],
    };

    const mockFeedbackPatterns = {
      totalFeedback: 1,
      jobMentions: { e2e: 1 },
      repoMentions: {},
      painPoints: ["flaky"],
      teamConcerns: { "Team A": 1 },
    };

    const mockCorrelations = [
      {
        jobName: "e2e-tests",
        repo: "bloomerang/volunteer-portal",
        feedbackCount: 2,
        failureCount: 3,
        impactScore: 23,
        feedbackSamples: ["Test fails all the time"],
        teams: ["Team A"],
      },
    ];

    beforeEach(() => {
      consoleLogSpy = jest.spyOn(console, "log").mockImplementation();
      consoleErrorSpy = jest.spyOn(console, "error").mockImplementation();
      processExitSpy = jest.spyOn(process, "exit").mockImplementation(() => {
        throw new Error("process.exit called");
      });

      (parseRunHistory as jest.Mock).mockReturnValue(mockRunHistory);
      (aggregateByRepo as jest.Mock).mockReturnValue(mockRepoStats);
      (analyzeJobPerformance as jest.Mock).mockReturnValue(mockAnalysis);
      (parseDeveloperFeedback as jest.Mock).mockReturnValue(mockFeedback);
      (analyzeFeedbackPatterns as jest.Mock).mockReturnValue(
        mockFeedbackPatterns,
      );
      (correlateFeedbackWithRuns as jest.Mock).mockReturnValue(
        mockCorrelations,
      );
    });

    afterEach(() => {
      consoleLogSpy.mockRestore();
      consoleErrorSpy.mockRestore();
      processExitSpy.mockRestore();
      jest.clearAllMocks();
    });

    it("should call runAnalyzer helpers with correct paths", () => {
      main();

      expect(parseRunHistory).toHaveBeenCalledWith("./data/run-history.json");
      expect(aggregateByRepo).toHaveBeenCalledWith(mockRunHistory);
      expect(analyzeJobPerformance).toHaveBeenCalledWith(mockRunHistory);
    });

    it("should call feedbackAnalyzer helpers with correct paths", () => {
      main();

      expect(parseDeveloperFeedback).toHaveBeenCalledWith(
        "./data/developer-feedback.json",
      );
      expect(analyzeFeedbackPatterns).toHaveBeenCalledWith(mockFeedback);
      expect(correlateFeedbackWithRuns).toHaveBeenCalledWith(
        mockFeedback,
        mockRunHistory,
      );
    });

    it("should display pipeline health summary", () => {
      main();

      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining("PIPELINE HEALTH SUMMARY"),
      );
      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining("bloomerang/donor-crm"),
      );
    });

    it("should display flaky test section", () => {
      main();

      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining("FLAKY TEST DETECTION"),
      );
    });

    it("should display job performance analysis", () => {
      main();

      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining("JOB PERFORMANCE ANALYSIS"),
      );
    });

    it("should display developer feedback section", () => {
      main();

      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining("DEVELOPER FEEDBACK ANALYSIS"),
      );
    });

    it("should display correlations with feedback", () => {
      main();

      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining("e2e-tests"),
      );
      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining("Impact Score"),
      );
    });

    it("should display recommendations section", () => {
      main();

      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining("IMPROVEMENT RECOMMENDATIONS"),
      );
    });

    it("should handle flaky tests when present", () => {
      const analysisWithFlaky = {
        ...mockAnalysis,
        flakyTests: [
          {
            jobName: "e2e-tests",
            repo: "bloomerang/volunteer-portal",
            branch: "feat/test",
            totalRuns: 5,
            failureCount: 2,
            flakinessRate: 40,
            affectedRuns: ["run-001", "run-002"],
            commonFailureMessage: "Timeout error",
          },
        ],
      };
      (analyzeJobPerformance as jest.Mock).mockReturnValue(analysisWithFlaky);

      main();

      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining("Found 1 flaky test"),
      );
      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining("e2e-tests"),
      );
    });

    it("should handle errors gracefully", () => {
      (parseRunHistory as jest.Mock).mockImplementation(() => {
        throw new Error("File not found");
      });

      expect(() => main()).toThrow("process.exit called");

      expect(consoleErrorSpy).toHaveBeenCalledWith("Error:", "File not found");
      expect(processExitSpy).toHaveBeenCalledWith(1);
    });
  });
});
