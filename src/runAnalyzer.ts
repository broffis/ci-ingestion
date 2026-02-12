import * as fs from "fs";

// ============================================================================
// Type Definitions
// ============================================================================

export interface JobRun {
  name: string;
  status: "success" | "failure" | "skipped";
  duration_sec?: number;
  failure_message?: string;
}

export interface CIRun {
  id: string;
  repo: string;
  branch: string;
  trigger: string;
  actor: string;
  started_at: string;
  jobs: JobRun[];
}

export interface RunHistory {
  runs: CIRun[];
}

export interface JobStats {
  jobName: string;
  totalRuns: number;
  successCount: number;
  failureCount: number;
  skippedCount: number;
  successRate: number;
  avgDuration: number;
  minDuration: number;
  maxDuration: number;
  failureMessages: string[];
}

export interface JobStatsMap {
  [jobName: string]: JobStats;
}

export interface FlakyTest {
  jobName: string;
  repo: string;
  branch: string;
  totalRuns: number;
  failureCount: number;
  flakinessRate: number;
  affectedRuns: string[];
  commonFailureMessage?: string;
}

export interface RepoStats {
  repo: string;
  totalRuns: number;
  successRate: number;
  totalDuration: number;
  avgRunDuration: number;
  slowestJob: string;
  slowestJobDuration: number;
}

export interface RepoStatsMap {
  [repo: string]: RepoStats;
}

export interface PerformanceAnalysis {
  jobStats: JobStats[];
  flakyTests: FlakyTest[];
  repoStats: RepoStats[];
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Parse run history from a JSON file
 * @param filePath - Path to the run-history.json file
 * @returns Parsed run history
 */
export function parseRunHistory(filePath: string): RunHistory {
  try {
    const fileContent = fs.readFileSync(filePath, "utf-8");
    return JSON.parse(fileContent) as RunHistory;
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(`Failed to parse run history: ${error.message}`);
    }
    throw error;
  }
}

/**
 * Calculate statistics for each job across all runs
 * @param runHistory - Parsed run history
 * @returns Map of job statistics
 */
export function calculateJobStats(runHistory: RunHistory): JobStatsMap {
  const statsMap: JobStatsMap = {};

  for (const run of runHistory.runs) {
    for (const job of run.jobs) {
      if (!statsMap[job.name]) {
        statsMap[job.name] = {
          jobName: job.name,
          totalRuns: 0,
          successCount: 0,
          failureCount: 0,
          skippedCount: 0,
          successRate: 0,
          avgDuration: 0,
          minDuration: Infinity,
          maxDuration: 0,
          failureMessages: [],
        };
      }

      const stats = statsMap[job.name];
      stats.totalRuns++;

      if (job.status === "success") {
        stats.successCount++;
        if (job.duration_sec !== undefined) {
          // Update min/max/avg for successful runs only
          stats.minDuration = Math.min(stats.minDuration, job.duration_sec);
          stats.maxDuration = Math.max(stats.maxDuration, job.duration_sec);
        }
      } else if (job.status === "failure") {
        stats.failureCount++;
        if (job.failure_message) {
          stats.failureMessages.push(job.failure_message);
        }
      } else if (job.status === "skipped") {
        stats.skippedCount++;
      }
    }
  }

  // Calculate derived metrics
  for (const jobName in statsMap) {
    const stats = statsMap[jobName];

    // Success rate excludes skipped jobs
    const nonSkippedRuns = stats.totalRuns - stats.skippedCount;
    stats.successRate =
      nonSkippedRuns > 0 ? (stats.successCount / nonSkippedRuns) * 100 : 0;

    // Calculate average duration from successful runs
    let totalDuration = 0;
    let durationCount = 0;

    for (const run of runHistory.runs) {
      for (const job of run.jobs) {
        if (
          job.name === jobName &&
          job.status === "success" &&
          job.duration_sec !== undefined
        ) {
          totalDuration += job.duration_sec;
          durationCount++;
        }
      }
    }

    stats.avgDuration = durationCount > 0 ? totalDuration / durationCount : 0;

    // Reset infinity to 0 if no successful runs
    if (stats.minDuration === Infinity) {
      stats.minDuration = 0;
    }
  }

  return statsMap;
}

/**
 * Detect flaky tests - tests that fail intermittently on the same branch
 * @param runHistory - Parsed run history
 * @returns List of flaky tests
 */
export function detectFlakyTests(runHistory: RunHistory): FlakyTest[] {
  // Group runs by repo + branch + job
  const branchJobs = new Map<
    string,
    {
      runs: { id: string; status: string; failureMessage?: string }[];
    }
  >();

  for (const run of runHistory.runs) {
    for (const job of run.jobs) {
      const key = `${run.repo}::${run.branch}::${job.name}`;

      if (!branchJobs.has(key)) {
        branchJobs.set(key, { runs: [] });
      }

      branchJobs.get(key)!.runs.push({
        id: run.id,
        status: job.status,
        failureMessage: job.failure_message,
      });
    }
  }

  const flakyTests: FlakyTest[] = [];

  // Identify flaky tests (both failures and successes on same branch)
  for (const [key, data] of branchJobs.entries()) {
    const hasSuccess = data.runs.some((r) => r.status === "success");
    const hasFailure = data.runs.some((r) => r.status === "failure");

    // Only report if test has both successes and failures (flaky behavior)
    if (hasSuccess && hasFailure) {
      const [repo, branch, jobName] = key.split("::");
      const failureCount = data.runs.filter(
        (r) => r.status === "failure",
      ).length;
      const failedRuns = data.runs
        .filter((r) => r.status === "failure")
        .map((r) => r.id);

      const failureMessages = data.runs
        .filter((r) => r.failureMessage)
        .map((r) => r.failureMessage!);

      const commonFailureMessage =
        failureMessages.length > 0 ? failureMessages[0] : undefined;

      flakyTests.push({
        jobName,
        repo,
        branch,
        totalRuns: data.runs.length,
        failureCount,
        flakinessRate: (failureCount / data.runs.length) * 100,
        affectedRuns: failedRuns,
        commonFailureMessage,
      });
    }
  }

  return flakyTests.sort((a, b) => b.flakinessRate - a.flakinessRate);
}

/**
 * Aggregate statistics by repository
 * @param runHistory - Parsed run history
 * @returns Map of repository statistics
 */
export function aggregateByRepo(runHistory: RunHistory): RepoStatsMap {
  const repoMap: RepoStatsMap = {};

  for (const run of runHistory.runs) {
    if (!repoMap[run.repo]) {
      repoMap[run.repo] = {
        repo: run.repo,
        totalRuns: 0,
        successRate: 0,
        totalDuration: 0,
        avgRunDuration: 0,
        slowestJob: "",
        slowestJobDuration: 0,
      };
    }

    const repoStats = repoMap[run.repo];
    repoStats.totalRuns++;

    let runDuration = 0;
    let slowestJobInRun = "";
    let slowestDurationInRun = 0;

    for (const job of run.jobs) {
      if (job.duration_sec !== undefined) {
        runDuration += job.duration_sec;

        if (job.duration_sec > slowestDurationInRun) {
          slowestDurationInRun = job.duration_sec;
          slowestJobInRun = job.name;
        }
      }
    }

    repoStats.totalDuration += runDuration;

    // Track slowest job across all runs
    if (slowestDurationInRun > repoStats.slowestJobDuration) {
      repoStats.slowestJobDuration = slowestDurationInRun;
      repoStats.slowestJob = slowestJobInRun;
    }
  }

  // Calculate derived metrics
  for (const repo in repoMap) {
    const stats = repoMap[repo];
    stats.avgRunDuration =
      stats.totalRuns > 0 ? stats.totalDuration / stats.totalRuns : 0;

    // Calculate success rate
    let totalJobs = 0;
    let successfulJobs = 0;

    for (const run of runHistory.runs) {
      if (run.repo === repo) {
        for (const job of run.jobs) {
          if (job.status !== "skipped") {
            totalJobs++;
            if (job.status === "success") {
              successfulJobs++;
            }
          }
        }
      }
    }

    stats.successRate = totalJobs > 0 ? (successfulJobs / totalJobs) * 100 : 0;
  }

  return repoMap;
}

/**
 * Perform comprehensive job performance analysis
 * @param runHistory - Parsed run history
 * @returns Complete performance analysis
 */
export function analyzeJobPerformance(
  runHistory: RunHistory,
): PerformanceAnalysis {
  const jobStatsMap = calculateJobStats(runHistory);
  const flakyTests = detectFlakyTests(runHistory);
  const repoStatsMap = aggregateByRepo(runHistory);

  // Convert maps to sorted arrays
  const jobStats = Object.values(jobStatsMap).sort(
    (a, b) => b.successRate - a.successRate,
  );

  const repoStats = Object.values(repoStatsMap).sort(
    (a, b) => b.totalRuns - a.totalRuns,
  );

  return {
    jobStats,
    flakyTests,
    repoStats,
  };
}
