import * as fs from "fs";
import { RunHistory } from "./runAnalyzer";

// ============================================================================
// Type Definitions
// ============================================================================

export interface FeedbackItem {
  author: string;
  team: string;
  comment: string;
}

export interface DeveloperFeedback {
  feedback: FeedbackItem[];
}

export interface FeedbackPatterns {
  totalFeedback: number;
  jobMentions: { [jobType: string]: number };
  repoMentions: { [repo: string]: number };
  painPoints: string[];
  teamConcerns: { [team: string]: number };
}

export interface FeedbackCorrelation {
  jobName: string;
  repo: string;
  feedbackCount: number;
  failureCount: number;
  impactScore: number;
  feedbackSamples: string[];
  teams: string[];
  totalDuration: number;
  averageDuration: number;
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Parse developer feedback from a JSON file
 * @param filePath - Path to the developer-feedback.json file
 * @returns Parsed developer feedback
 */
export function parseDeveloperFeedback(filePath: string): DeveloperFeedback {
  try {
    const fileContent = fs.readFileSync(filePath, "utf-8");
    return JSON.parse(fileContent) as DeveloperFeedback;
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(`Failed to parse developer feedback: ${error.message}`);
    }
    throw error;
  }
}

/**
 * Analyze patterns in developer feedback
 * @param feedback - Parsed developer feedback
 * @returns Analysis of feedback patterns
 */
export function analyzeFeedbackPatterns(
  feedback: DeveloperFeedback,
): FeedbackPatterns {
  const patterns: FeedbackPatterns = {
    totalFeedback: feedback.feedback.length,
    jobMentions: {},
    repoMentions: {},
    painPoints: [],
    teamConcerns: {},
  };

  // Keywords that indicate pain points
  const painPointKeywords = [
    "flaky",
    "fails",
    "failing",
    "timeout",
    "slow",
    "waste",
    "frustrating",
    "re-run",
    "rerun",
    "broken",
  ];

  // Common job type keywords
  const jobKeywords = [
    "e2e",
    "integration",
    "unit",
    "test",
    "lint",
    "build",
    "deploy",
  ];

  // Common repo identifiers
  const repoKeywords = [
    "volunteer-portal",
    "giving-api",
    "donor-crm",
    "admin-console",
    "event-processor",
    "notification-service",
  ];

  for (const item of feedback.feedback) {
    const commentLower = item.comment.toLowerCase();

    // Track team concerns
    patterns.teamConcerns[item.team] =
      (patterns.teamConcerns[item.team] || 0) + 1;

    // Extract job mentions
    for (const job of jobKeywords) {
      if (commentLower.includes(job)) {
        patterns.jobMentions[job] = (patterns.jobMentions[job] || 0) + 1;
      }
    }

    // Extract repo mentions
    for (const repo of repoKeywords) {
      if (commentLower.includes(repo)) {
        patterns.repoMentions[repo] = (patterns.repoMentions[repo] || 0) + 1;
      }
    }

    // Extract pain points
    for (const keyword of painPointKeywords) {
      if (
        commentLower.includes(keyword) &&
        !patterns.painPoints.includes(keyword)
      ) {
        patterns.painPoints.push(keyword);
      }
    }
  }

  return patterns;
}

/**
 * Correlate developer feedback with CI run failures
 * @param feedback - Parsed developer feedback
 * @param runHistory - CI run history
 * @returns Correlated feedback with run data, sorted by impact
 */
export function correlateFeedbackWithRuns(
  feedback: DeveloperFeedback,
  runHistory: RunHistory,
): FeedbackCorrelation[] {
  const correlationMap = new Map<string, FeedbackCorrelation>();

  // First, collect all failures from runs
  for (const run of runHistory.runs) {
    for (const job of run.jobs) {
      if (job.status === "failure") {
        const key = `${run.repo}::${job.name}`;

        if (!correlationMap.has(key)) {
          correlationMap.set(key, {
            jobName: job.name,
            repo: run.repo,
            feedbackCount: 0,
            failureCount: 0,
            impactScore: 0,
            feedbackSamples: [],
            teams: [],
            totalDuration: 0,
            averageDuration: 0,
          });
        }

        const correlation = correlationMap.get(key)!;
        correlation.failureCount++;
        if (job.duration_sec !== undefined) {
          correlation.totalDuration += job.duration_sec;
        }
      }
    }
  }

  // Now correlate with feedback
  for (const item of feedback.feedback) {
    const commentLower = item.comment.toLowerCase();

    // Try to match feedback to jobs/repos
    for (const [key, correlation] of correlationMap.entries()) {
      const repoName = correlation.repo.split("/")[1] || correlation.repo;
      const jobNameParts = correlation.jobName.split("-");

      // Check if feedback mentions this job or repo
      let isRelevant = false;

      // Check for repo mention
      if (commentLower.includes(repoName.toLowerCase())) {
        isRelevant = true;
      }

      // Check for job type mention
      for (const part of jobNameParts) {
        if (commentLower.includes(part.toLowerCase())) {
          isRelevant = true;
          break;
        }
      }

      if (isRelevant) {
        correlation.feedbackCount++;
        if (correlation.feedbackSamples.length < 3) {
          correlation.feedbackSamples.push(item.comment);
        }
        if (!correlation.teams.includes(item.team)) {
          correlation.teams.push(item.team);
        }
      }
    }
  }

  // Calculate impact score and average duration
  // Impact: feedbackCount * 10 + failureCount (weighs developer complaints heavily)
  for (const correlation of correlationMap.values()) {
    correlation.impactScore =
      correlation.feedbackCount * 10 + correlation.failureCount;
    correlation.averageDuration =
      correlation.failureCount > 0
        ? Math.round(correlation.totalDuration / correlation.failureCount)
        : 0;
  }

  // Convert to array and sort by impact score descending
  // Only return correlations where feedback exists
  const results = Array.from(correlationMap.values())
    .filter((c) => {
      console.log(
        `Filtering: feedbackCount=${c.feedbackCount}, jobName=${c.jobName}, ` +
          `avgDuration=${c.averageDuration}s, totalDuration=${c.totalDuration}s`,
      );
      return c.feedbackCount > 0;
    })
    .sort((a, b) => b.impactScore - a.impactScore);
  console.log(`Returning ${results.length} correlations`);
  return results;
}
