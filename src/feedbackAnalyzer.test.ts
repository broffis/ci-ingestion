import {
  parseDeveloperFeedback,
  analyzeFeedbackPatterns,
  correlateFeedbackWithRuns,
  FeedbackCorrelation,
} from "./feedbackAnalyzer";
import { RunHistory } from "./runAnalyzer";
import * as path from "path";

describe("Feedback Analyzer", () => {
  const sampleFeedback = {
    feedback: [
      {
        author: "alice",
        team: "Team A",
        comment:
          "The e2e test in volunteer-portal fails all the time. So frustrating!",
      },
      {
        author: "bob",
        team: "Team B",
        comment:
          "stripe-mock connection keeps hitting timeout in giving-api integration tests.",
      },
      {
        author: "carol",
        team: "Team A",
        comment: "volunteer-signup e2e test is flaky, we re-run it constantly.",
      },
    ],
  };

  const sampleRuns: RunHistory = {
    runs: [
      {
        id: "run-001",
        repo: "bloomerang/volunteer-portal",
        branch: "feat/test",
        trigger: "pull_request",
        actor: "alice",
        started_at: "2026-01-08T09:12:00Z",
        jobs: [
          {
            name: "e2e-tests",
            status: "failure",
            duration_sec: 540,
            failure_message: "Timeout in volunteer-signup test",
          },
        ],
      },
      {
        id: "run-002",
        repo: "bloomerang/giving-api",
        branch: "feat/test",
        trigger: "pull_request",
        actor: "bob",
        started_at: "2026-01-08T10:00:00Z",
        jobs: [
          {
            name: "integration-tests",
            status: "failure",
            duration_sec: 480,
            failure_message: "Connection refused: stripe-mock",
          },
        ],
      },
    ],
  };

  describe("parseDeveloperFeedback", () => {
    it("should read and parse the developer-feedback.json file", () => {
      const result = parseDeveloperFeedback(
        path.join(__dirname, "../data/developer-feedback.json"),
      );
      expect(result).toHaveProperty("feedback");
      expect(Array.isArray(result.feedback)).toBe(true);
    });

    it("should throw an error if file does not exist", () => {
      expect(() => parseDeveloperFeedback("nonexistent.json")).toThrow();
    });

    it("should parse valid feedback structure", () => {
      const result = parseDeveloperFeedback(
        path.join(__dirname, "../data/developer-feedback.json"),
      );
      expect(result.feedback.length).toBeGreaterThan(0);
      expect(result.feedback[0]).toHaveProperty("author");
      expect(result.feedback[0]).toHaveProperty("team");
      expect(result.feedback[0]).toHaveProperty("comment");
    });
  });

  describe("analyzeFeedbackPatterns", () => {
    it("should extract job mentions from feedback", () => {
      const patterns = analyzeFeedbackPatterns(sampleFeedback);

      expect(patterns).toHaveProperty("jobMentions");
      expect(patterns.jobMentions["e2e"]).toBeGreaterThan(0);
    });

    it("should extract repo mentions from feedback", () => {
      const patterns = analyzeFeedbackPatterns(sampleFeedback);

      expect(patterns).toHaveProperty("repoMentions");
      expect(patterns.repoMentions["volunteer-portal"]).toBeGreaterThan(0);
      expect(patterns.repoMentions["giving-api"]).toBeGreaterThan(0);
    });

    it("should identify pain points by keywords", () => {
      const patterns = analyzeFeedbackPatterns(sampleFeedback);

      expect(patterns).toHaveProperty("painPoints");
      expect(patterns.painPoints).toContain("flaky");
      expect(patterns.painPoints).toContain("fails");
      expect(patterns.painPoints).toContain("timeout");
    });

    it("should track feedback by team", () => {
      const patterns = analyzeFeedbackPatterns(sampleFeedback);

      expect(patterns).toHaveProperty("teamConcerns");
      expect(patterns.teamConcerns["Team A"]).toBeGreaterThan(0);
    });

    it("should count total feedback items", () => {
      const patterns = analyzeFeedbackPatterns(sampleFeedback);

      expect(patterns.totalFeedback).toBe(3);
    });

    it("should handle empty feedback array", () => {
      const patterns = analyzeFeedbackPatterns({ feedback: [] });

      expect(patterns.totalFeedback).toBe(0);
      expect(patterns.jobMentions).toEqual({});
      expect(patterns.repoMentions).toEqual({});
    });
  });

  describe("correlateFeedbackWithRuns", () => {
    it("should match feedback to failing jobs", () => {
      const correlation = correlateFeedbackWithRuns(sampleFeedback, sampleRuns);

      expect(correlation).toHaveLength(2);
    });

    it("should include job name and repo in correlation", () => {
      const correlation = correlateFeedbackWithRuns(sampleFeedback, sampleRuns);

      const e2eCorrelation = correlation.find(
        (c: FeedbackCorrelation) => c.jobName === "e2e-tests",
      );
      expect(e2eCorrelation).toBeDefined();
      expect(e2eCorrelation?.repo).toBe("bloomerang/volunteer-portal");
    });

    it("should count related feedback items", () => {
      const correlation = correlateFeedbackWithRuns(sampleFeedback, sampleRuns);

      const e2eCorrelation = correlation.find(
        (c: FeedbackCorrelation) => c.jobName === "e2e-tests",
      );
      expect(e2eCorrelation?.feedbackCount).toBeGreaterThan(0);
    });

    it("should include sample feedback comments", () => {
      const correlation = correlateFeedbackWithRuns(sampleFeedback, sampleRuns);

      const e2eCorrelation = correlation.find(
        (c: FeedbackCorrelation) => c.jobName === "e2e-tests",
      );
      expect(e2eCorrelation?.feedbackSamples).toBeDefined();
      expect(e2eCorrelation?.feedbackSamples.length).toBeGreaterThan(0);
    });

    it("should count failure occurrences", () => {
      const correlation = correlateFeedbackWithRuns(sampleFeedback, sampleRuns);

      const e2eCorrelation = correlation.find(
        (c: FeedbackCorrelation) => c.jobName === "e2e-tests",
      );
      expect(e2eCorrelation?.failureCount).toBe(1);
    });

    it("should calculate impact score", () => {
      const correlation = correlateFeedbackWithRuns(sampleFeedback, sampleRuns);

      const e2eCorrelation = correlation.find(
        (c: FeedbackCorrelation) => c.jobName === "e2e-tests",
      );
      expect(e2eCorrelation?.impactScore).toBeGreaterThan(0);
    });

    it("should track total duration", () => {
      const correlation = correlateFeedbackWithRuns(sampleFeedback, sampleRuns);

      const e2eCorrelation = correlation.find(
        (c: FeedbackCorrelation) => c.jobName === "e2e-tests",
      );
      expect(e2eCorrelation?.totalDuration).toBe(540);
    });

    it("should calculate average duration", () => {
      const correlation = correlateFeedbackWithRuns(sampleFeedback, sampleRuns);

      const e2eCorrelation = correlation.find(
        (c: FeedbackCorrelation) => c.jobName === "e2e-tests",
      );
      expect(e2eCorrelation?.averageDuration).toBe(540);
    });

    it("should calculate average duration across multiple failures", () => {
      const multipleFailures: RunHistory = {
        runs: [
          {
            id: "run-001",
            repo: "bloomerang/volunteer-portal",
            branch: "feat/test",
            trigger: "pull_request",
            actor: "alice",
            started_at: "2026-01-08T09:12:00Z",
            jobs: [
              {
                name: "e2e-tests",
                status: "failure",
                duration_sec: 600,
                failure_message: "Test failed",
              },
            ],
          },
          {
            id: "run-002",
            repo: "bloomerang/volunteer-portal",
            branch: "feat/test",
            trigger: "pull_request",
            actor: "alice",
            started_at: "2026-01-08T10:00:00Z",
            jobs: [
              {
                name: "e2e-tests",
                status: "failure",
                duration_sec: 400,
                failure_message: "Test failed",
              },
            ],
          },
        ],
      };

      const correlation = correlateFeedbackWithRuns(
        sampleFeedback,
        multipleFailures,
      );

      const e2eCorrelation = correlation.find(
        (c: FeedbackCorrelation) => c.jobName === "e2e-tests",
      );
      expect(e2eCorrelation?.totalDuration).toBe(1000);
      expect(e2eCorrelation?.averageDuration).toBe(500); // (600 + 400) / 2
      expect(e2eCorrelation?.failureCount).toBe(2);
    });

    it("should handle undefined duration_sec", () => {
      const runsWithUndefinedDuration: RunHistory = {
        runs: [
          {
            id: "run-001",
            repo: "bloomerang/volunteer-portal",
            branch: "feat/test",
            trigger: "pull_request",
            actor: "alice",
            started_at: "2026-01-08T09:12:00Z",
            jobs: [
              {
                name: "e2e-tests",
                status: "failure",
                duration_sec: undefined,
                failure_message: "Test failed",
              },
            ],
          },
        ],
      };

      const correlation = correlateFeedbackWithRuns(
        sampleFeedback,
        runsWithUndefinedDuration,
      );

      const e2eCorrelation = correlation.find(
        (c: FeedbackCorrelation) => c.jobName === "e2e-tests",
      );
      expect(e2eCorrelation?.totalDuration).toBe(0);
      expect(e2eCorrelation?.averageDuration).toBe(0);
      expect(e2eCorrelation?.failureCount).toBe(1);
    });

    it("should sort by impact score descending", () => {
      const correlation = correlateFeedbackWithRuns(sampleFeedback, sampleRuns);

      // Should be sorted with highest impact first
      if (correlation.length > 1) {
        expect(correlation[0].impactScore).toBeGreaterThanOrEqual(
          correlation[1].impactScore,
        );
      }
    });

    it("should handle runs with no failures", () => {
      const successfulRuns: RunHistory = {
        runs: [
          {
            id: "run-001",
            repo: "bloomerang/test",
            branch: "feat/test",
            trigger: "pull_request",
            actor: "alice",
            started_at: "2026-01-08T09:12:00Z",
            jobs: [{ name: "lint", status: "success", duration_sec: 40 }],
          },
        ],
      };

      const correlation = correlateFeedbackWithRuns(
        sampleFeedback,
        successfulRuns,
      );

      // Should still find correlations based on feedback, but with 0 failures
      expect(correlation).toBeDefined();
    });

    it("should handle empty feedback", () => {
      const correlation = correlateFeedbackWithRuns(
        { feedback: [] },
        sampleRuns,
      );

      expect(correlation).toEqual([]);
    });
  });
});
