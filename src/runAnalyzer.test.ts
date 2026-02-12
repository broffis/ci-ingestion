import {
  parseRunHistory,
  analyzeJobPerformance,
  calculateJobStats,
  detectFlakyTests,
  aggregateByRepo,
  RunHistory,
} from "./runAnalyzer";
import * as path from "path";

describe("Run History Analyzer", () => {
  const sampleRuns: RunHistory = {
    runs: [
      {
        id: "run-001",
        repo: "bloomerang/donor-crm",
        branch: "feat/test",
        trigger: "pull_request",
        actor: "alice",
        started_at: "2026-01-08T09:12:00Z",
        jobs: [
          { name: "lint", status: "success", duration_sec: 42 },
          { name: "test", status: "success", duration_sec: 100 },
        ],
      },
      {
        id: "run-002",
        repo: "bloomerang/donor-crm",
        branch: "feat/test",
        trigger: "pull_request",
        actor: "alice",
        started_at: "2026-01-08T10:00:00Z",
        jobs: [
          { name: "lint", status: "success", duration_sec: 45 },
          {
            name: "test",
            status: "failure",
            duration_sec: 50,
            failure_message: "FAIL test.ts > should work\nAssertionError",
          },
        ],
      },
      {
        id: "run-003",
        repo: "bloomerang/donor-crm",
        branch: "feat/test",
        trigger: "pull_request",
        actor: "alice",
        started_at: "2026-01-08T11:00:00Z",
        jobs: [
          { name: "lint", status: "success", duration_sec: 40 },
          { name: "test", status: "success", duration_sec: 95 },
        ],
      },
    ],
  };

  describe("parseRunHistory", () => {
    it("should read and parse the run-history.json file", () => {
      const result = parseRunHistory(
        path.join(__dirname, "../data/run-history.json"),
      );
      expect(result).toHaveProperty("runs");
      expect(Array.isArray(result.runs)).toBe(true);
    });

    it("should throw an error if file does not exist", () => {
      expect(() => parseRunHistory("nonexistent.json")).toThrow();
    });

    it("should parse valid JSON structure with run data", () => {
      const result = parseRunHistory(
        path.join(__dirname, "../data/run-history.json"),
      );
      expect(result.runs.length).toBeGreaterThan(0);
      expect(result.runs[0]).toHaveProperty("id");
      expect(result.runs[0]).toHaveProperty("repo");
      expect(result.runs[0]).toHaveProperty("jobs");
    });
  });

  describe("calculateJobStats", () => {
    it("should calculate success rate for each job", () => {
      const stats = calculateJobStats(sampleRuns);

      // lint: 3 successes out of 3 = 100%
      expect(stats.lint.successRate).toBe(100);
      // test: 2 successes out of 3 = 66.67%
      expect(stats.test.successRate).toBeCloseTo(66.67, 1);
    });

    it("should calculate total runs for each job", () => {
      const stats = calculateJobStats(sampleRuns);

      expect(stats.lint.totalRuns).toBe(3);
      expect(stats.test.totalRuns).toBe(3);
    });

    it("should count successes and failures", () => {
      const stats = calculateJobStats(sampleRuns);

      expect(stats.lint.successCount).toBe(3);
      expect(stats.lint.failureCount).toBe(0);

      expect(stats.test.successCount).toBe(2);
      expect(stats.test.failureCount).toBe(1);
    });

    it("should calculate average duration for successful runs", () => {
      const stats = calculateJobStats(sampleRuns);

      // lint: (42 + 45 + 40) / 3 = 42.33
      expect(stats.lint.avgDuration).toBeCloseTo(42.33, 1);
      // test: (100 + 95) / 2 = 97.5 (only successful runs)
      expect(stats.test.avgDuration).toBeCloseTo(97.5, 1);
    });

    it("should track min and max durations", () => {
      const stats = calculateJobStats(sampleRuns);

      expect(stats.lint.minDuration).toBe(40);
      expect(stats.lint.maxDuration).toBe(45);
    });

    it("should handle skipped jobs correctly", () => {
      const runsWithSkipped: RunHistory = {
        runs: [
          {
            id: "run-001",
            repo: "test/repo",
            branch: "test",
            trigger: "pull_request",
            actor: "alice",
            started_at: "2026-01-08T09:12:00Z",
            jobs: [{ name: "build", status: "skipped" }],
          },
        ],
      };

      const stats = calculateJobStats(runsWithSkipped);
      expect(stats.build.skippedCount).toBe(1);
      expect(stats.build.totalRuns).toBe(1);
      expect(stats.build.successRate).toBe(0);
    });

    it("should collect all failure messages", () => {
      const stats = calculateJobStats(sampleRuns);

      expect(stats.test.failureMessages).toHaveLength(1);
      expect(stats.test.failureMessages[0]).toContain("AssertionError");
    });

    it("should handle empty runs array", () => {
      const stats = calculateJobStats({ runs: [] });
      expect(stats).toEqual({});
    });
  });

  describe("detectFlakyTests", () => {
    it("should identify jobs that fail and then succeed on same branch", () => {
      const flaky = detectFlakyTests(sampleRuns);

      // test job failed in run-002 but succeeded in run-001 and run-003 on same branch
      expect(flaky).toHaveLength(1);
      expect(flaky[0].jobName).toBe("test");
      expect(flaky[0].repo).toBe("bloomerang/donor-crm");
      expect(flaky[0].branch).toBe("feat/test");
    });

    it("should track affected runs for flaky tests", () => {
      const flaky = detectFlakyTests(sampleRuns);

      expect(flaky[0].affectedRuns).toContain("run-002");
      expect(flaky[0].totalRuns).toBe(3);
      expect(flaky[0].failureCount).toBe(1);
    });

    it("should calculate flakiness percentage", () => {
      const flaky = detectFlakyTests(sampleRuns);

      // 1 failure out of 3 runs = 33.33% flaky
      expect(flaky[0].flakinessRate).toBeCloseTo(33.33, 1);
    });

    it("should not report jobs that always fail", () => {
      const alwaysFails: RunHistory = {
        runs: [
          {
            id: "run-001",
            repo: "test/repo",
            branch: "feat/test",
            trigger: "pull_request",
            actor: "alice",
            started_at: "2026-01-08T09:12:00Z",
            jobs: [
              {
                name: "test",
                status: "failure",
                duration_sec: 50,
                failure_message: "Error",
              },
            ],
          },
          {
            id: "run-002",
            repo: "test/repo",
            branch: "feat/test",
            trigger: "pull_request",
            actor: "alice",
            started_at: "2026-01-08T10:00:00Z",
            jobs: [
              {
                name: "test",
                status: "failure",
                duration_sec: 50,
                failure_message: "Error",
              },
            ],
          },
        ],
      };

      const flaky = detectFlakyTests(alwaysFails);
      expect(flaky).toHaveLength(0);
    });

    it("should group flaky tests by same failure message", () => {
      const flaky = detectFlakyTests(sampleRuns);

      expect(flaky[0]).toHaveProperty("commonFailureMessage");
    });
  });

  describe("aggregateByRepo", () => {
    it("should group statistics by repository", () => {
      const stats = aggregateByRepo(sampleRuns);

      expect(stats).toHaveProperty("bloomerang/donor-crm");
    });

    it("should calculate overall success rate per repo", () => {
      const stats = aggregateByRepo(sampleRuns);

      // 5 successes out of 6 jobs = 83.33%
      expect(stats["bloomerang/donor-crm"].successRate).toBeCloseTo(83.33, 1);
    });

    it("should calculate total run time per repo", () => {
      const stats = aggregateByRepo(sampleRuns);

      // run-001: 42 + 100 = 142
      // run-002: 45 + 50 = 95
      // run-003: 40 + 95 = 135
      // Total: 372
      expect(stats["bloomerang/donor-crm"].totalDuration).toBe(372);
    });

    it("should calculate average run duration per repo", () => {
      const stats = aggregateByRepo(sampleRuns);

      // 372 / 3 runs = 124
      expect(stats["bloomerang/donor-crm"].avgRunDuration).toBeCloseTo(124, 0);
    });

    it("should identify slowest job per repo", () => {
      const stats = aggregateByRepo(sampleRuns);

      expect(stats["bloomerang/donor-crm"].slowestJob).toBe("test");
    });

    it("should track total runs per repo", () => {
      const stats = aggregateByRepo(sampleRuns);

      expect(stats["bloomerang/donor-crm"].totalRuns).toBe(3);
    });

    it("should handle multiple repos", () => {
      const multiRepoRuns: RunHistory = {
        runs: [
          ...sampleRuns.runs,
          {
            id: "run-004",
            repo: "bloomerang/giving-api",
            branch: "feat/test",
            trigger: "pull_request",
            actor: "bob",
            started_at: "2026-01-08T12:00:00Z",
            jobs: [{ name: "lint", status: "success", duration_sec: 30 }],
          },
        ],
      };

      const stats = aggregateByRepo(multiRepoRuns);

      expect(Object.keys(stats)).toHaveLength(2);
      expect(stats).toHaveProperty("bloomerang/giving-api");
    });
  });

  describe("analyzeJobPerformance", () => {
    it("should return comprehensive analysis combining all metrics", () => {
      const analysis = analyzeJobPerformance(sampleRuns);

      expect(analysis).toHaveProperty("jobStats");
      expect(analysis).toHaveProperty("flakyTests");
      expect(analysis).toHaveProperty("repoStats");
    });

    it("should sort jobs by success rate", () => {
      const analysis = analyzeJobPerformance(sampleRuns);

      expect(analysis.jobStats[0].jobName).toBe("lint"); // 100% success
    });
  });
});
