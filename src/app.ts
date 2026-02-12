import * as fs from "fs";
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

export interface Job {
  name: string;
  avg_duration_sec: number;
}

export interface Workflow {
  repo: string;
  workflow: string;
  jobs: Job[];
}

export interface WorkflowDefinitions {
  workflows: Workflow[];
}

export interface JobAggregation {
  avgDuration: number;
  minDuration: number;
  maxDuration: number;
  count: number;
  repos: string[];
}

export interface AggregatedJobs {
  [jobName: string]: JobAggregation;
}

/**
 * Parse workflow definitions from a JSON file
 * @param filePath - Path to the workflow-definitions.json file
 * @returns Parsed workflow definitions
 */
export function parseWorkflowDefinitions(
  filePath: string,
): WorkflowDefinitions {
  try {
    const fileContent = fs.readFileSync(filePath, "utf-8");
    return JSON.parse(fileContent) as WorkflowDefinitions;
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(`Failed to parse workflow definitions: ${error.message}`);
    }
    throw error;
  }
}

/**
 * Aggregate job durations across all workflows
 * @param workflowData - Parsed workflow definitions
 * @returns Aggregated job statistics
 */
export function aggregateJobDurations(
  workflowData: WorkflowDefinitions,
): AggregatedJobs {
  const aggregated: AggregatedJobs = {};

  for (const workflow of workflowData.workflows) {
    for (const job of workflow.jobs) {
      if (!aggregated[job.name]) {
        aggregated[job.name] = {
          avgDuration: 0,
          minDuration: job.avg_duration_sec,
          maxDuration: job.avg_duration_sec,
          count: 0,
          repos: [],
        };
      }

      const agg = aggregated[job.name];

      // Update min/max
      agg.minDuration = Math.min(agg.minDuration, job.avg_duration_sec);
      agg.maxDuration = Math.max(agg.maxDuration, job.avg_duration_sec);

      // Track repos
      if (!agg.repos.includes(workflow.repo)) {
        agg.repos.push(workflow.repo);
      }

      // Accumulate for average calculation
      agg.avgDuration =
        (agg.avgDuration * agg.count + job.avg_duration_sec) / (agg.count + 1);
      agg.count++;
    }
  }

  return aggregated;
}

/**
 * Main function to run the comprehensive CI analysis
 */
export function main(): void {
  const workflowPath = "./data/workflow-definitions.json";
  const runHistoryPath = "./data/run-history.json";
  const feedbackPath = "./data/developer-feedback.json";

  try {
    console.log(
      "╔═══════════════════════════════════════════════════════════╗",
    );
    console.log(
      "║         CI/CD Pipeline Analysis & Health Report           ║",
    );
    console.log(
      "╚═══════════════════════════════════════════════════════════╝\n",
    );

    // ========================================================================
    // Part 1: Pipeline Health Summary (by Repository)
    // ========================================================================
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("📊 PIPELINE HEALTH SUMMARY");
    console.log(
      "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n",
    );

    const runHistory = parseRunHistory(runHistoryPath);
    const repoStats = aggregateByRepo(runHistory);

    // Sort by success rate (ascending) to show problem repos first
    const sortedRepos = Object.values(repoStats).sort(
      (a, b) => a.successRate - b.successRate,
    );

    for (const repo of sortedRepos) {
      const healthIcon =
        repo.successRate >= 90 ? "✅" : repo.successRate >= 70 ? "⚠️" : "❌";
      console.log(`${healthIcon} ${repo.repo}`);
      console.log(
        `   Success Rate: ${repo.successRate.toFixed(1)}% (${repo.totalRuns} runs)`,
      );
      console.log(
        `   Avg Run Duration: ${Math.round(repo.avgRunDuration)}s (${Math.floor(repo.avgRunDuration / 60)}m ${(repo.avgRunDuration % 60) | 0}s)`,
      );
      console.log(
        `   Bottleneck: ${repo.slowestJob} (${repo.slowestJobDuration}s)`,
      );
      console.log("");
    }

    // ========================================================================
    // Part 2: Flaky Test Detection
    // ========================================================================
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("🔥 FLAKY TEST DETECTION");
    console.log(
      "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n",
    );

    const analysis = analyzeJobPerformance(runHistory);

    if (analysis.flakyTests.length === 0) {
      console.log("✅ No flaky tests detected!\n");
    } else {
      console.log(`Found ${analysis.flakyTests.length} flaky test(s):\n`);

      for (const flaky of analysis.flakyTests) {
        console.log(`🔴 ${flaky.jobName} in ${flaky.repo}`);
        console.log(`   Branch: ${flaky.branch}`);
        console.log(
          `   Flakiness Rate: ${flaky.flakinessRate.toFixed(1)}% (${flaky.failureCount}/${flaky.totalRuns} runs failed)`,
        );
        console.log(`   Failed Runs: ${flaky.affectedRuns.join(", ")}`);
        if (flaky.commonFailureMessage) {
          const firstLine = flaky.commonFailureMessage.split("\n")[0];
          console.log(`   Error: ${firstLine.substring(0, 80)}...`);
        }
        console.log("");
      }

      // Calculate wasted time
      const totalFlakyFailures = analysis.flakyTests.reduce(
        (sum, t) => sum + t.failureCount,
        0,
      );
      const estimatedWastedTime = totalFlakyFailures * 10; // Assume 10 min per re-run
      console.log(
        `⏱️  Estimated developer time wasted: ~${estimatedWastedTime} minutes\n`,
      );
    }

    // ========================================================================
    // Part 3: Job Performance Analysis
    // ========================================================================
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("⚡ JOB PERFORMANCE ANALYSIS");
    console.log(
      "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n",
    );

    // Show slowest jobs
    const slowestJobs = [...analysis.jobStats]
      .filter((j) => j.successCount > 0)
      .sort((a, b) => b.avgDuration - a.avgDuration)
      .slice(0, 10);

    console.log("Top 10 Slowest Jobs:\n");
    for (let i = 0; i < slowestJobs.length; i++) {
      const job = slowestJobs[i];
      const icon = i < 3 ? "🐌" : "⏱️";
      console.log(
        `${icon} ${i + 1}. ${job.jobName}: ${Math.round(job.avgDuration)}s avg`,
      );
    }
    console.log("");

    // Show jobs with lowest success rates
    const unreliableJobs = [...analysis.jobStats]
      .filter((j) => j.successRate < 100 && j.totalRuns >= 3)
      .sort((a, b) => a.successRate - b.successRate)
      .slice(0, 5);

    if (unreliableJobs.length > 0) {
      console.log("Most Unreliable Jobs:\n");
      for (const job of unreliableJobs) {
        console.log(
          `⚠️  ${job.jobName}: ${job.successRate.toFixed(1)}% success rate (${job.failureCount}/${job.totalRuns} failures)`,
        );
      }
      console.log("");
    }

    // ========================================================================
    // Part 4: Expected Job Durations (from workflow definitions)
    // ========================================================================
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("📋 EXPECTED JOB DURATIONS (Workflow Definitions)");
    console.log(
      "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n",
    );

    const workflowData = parseWorkflowDefinitions(workflowPath);
    const aggregated = aggregateJobDurations(workflowData);

    const sortedJobs = Object.entries(aggregated)
      .sort(([, a], [, b]) => b.avgDuration - a.avgDuration)
      .slice(0, 5);

    for (const [jobName, stats] of sortedJobs) {
      console.log(`${jobName}:`);
      console.log(
        `  Expected: ${stats.avgDuration.toFixed(1)}s (min: ${stats.minDuration}s, max: ${stats.maxDuration}s)`,
      );
      console.log(`  Used in ${stats.count} repo(s)`);
    }
    console.log("");

    // ========================================================================
    // Part 5: Developer Feedback Analysis
    // ========================================================================
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("👥 DEVELOPER FEEDBACK ANALYSIS");
    console.log(
      "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n",
    );

    const developerFeedback = parseDeveloperFeedback(feedbackPath);
    const feedbackPatterns = analyzeFeedbackPatterns(developerFeedback);
    const correlations = correlateFeedbackWithRuns(
      developerFeedback,
      runHistory,
    );

    console.log(`Total Feedback Items: ${feedbackPatterns.totalFeedback}\n`);

    if (correlations.length > 0) {
      console.log("Jobs with Most Developer Complaints (sorted by impact):\n");

      for (let i = 0; i < Math.min(5, correlations.length); i++) {
        const corr = correlations[i];
        console.log(`${i + 1}. ${corr.jobName} in ${corr.repo}`);
        console.log(`   Impact Score: ${corr.impactScore}`);
        console.log(`   Developer Complaints: ${corr.feedbackCount}`);
        console.log(`   Technical Failures: ${corr.failureCount}`);
        console.log(`   Teams Affected: ${corr.teams.join(", ")}`);
        if (corr.feedbackSamples.length > 0) {
          console.log(`   Sample Feedback:`);
          corr.feedbackSamples.slice(0, 2).forEach((sample) => {
            const truncated =
              sample.length > 70 ? sample.substring(0, 70) + "..." : sample;
            console.log(`     - "${truncated}"`);
          });
        }
        console.log("");
      }
    } else {
      console.log(
        "✅ No significant correlations between feedback and failures.\n",
      );
    }

    if (feedbackPatterns.painPoints.length > 0) {
      console.log(
        `Common Pain Points: ${feedbackPatterns.painPoints.join(", ")}\n`,
      );
    }

    // ========================================================================
    // Part 6: Recommendations
    // ========================================================================
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("💡 IMPROVEMENT RECOMMENDATIONS");
    console.log(
      "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n",
    );

    const recommendations: string[] = [];

    // Prioritize based on developer feedback correlation
    if (correlations.length > 0) {
      const topComplaint = correlations[0];
      recommendations.push(
        `🔥 CRITICAL: Address "${topComplaint.jobName}" in ${topComplaint.repo} - ${topComplaint.feedbackCount} developer complaints + ${topComplaint.failureCount} failures`,
      );
    }

    // Recommend fixing flaky tests
    if (analysis.flakyTests.length > 0) {
      const topFlaky = analysis.flakyTests[0];
      recommendations.push(
        `🔥 HIGH PRIORITY: Fix flaky test "${topFlaky.jobName}" in ${topFlaky.repo} (${topFlaky.flakinessRate.toFixed(1)}% failure rate)`,
      );
    }

    // Recommend investigating repos with low success rates
    const problemRepos = sortedRepos.filter((r) => r.successRate < 80);
    if (problemRepos.length > 0) {
      recommendations.push(
        `⚠️  MEDIUM: Investigate ${problemRepos[0].repo} - only ${problemRepos[0].successRate.toFixed(1)}% success rate`,
      );
    }

    // Recommend optimizing slow jobs
    if (slowestJobs.length > 0 && slowestJobs[0].avgDuration > 300) {
      recommendations.push(
        `⏱️  MEDIUM: Optimize "${slowestJobs[0].jobName}" job - taking ${Math.round(slowestJobs[0].avgDuration)}s on average`,
      );
    }

    // Recommend investigating unreliable infrastructure
    const infraFailures = analysis.jobStats.filter((j) =>
      j.failureMessages.some(
        (msg) =>
          msg.includes("Connection refused") ||
          msg.includes("stripe-mock") ||
          msg.includes("Too many open files"),
      ),
    );
    if (infraFailures.length > 0) {
      recommendations.push(
        `🔧 HIGH PRIORITY: Fix infrastructure issues with stripe-mock service (causing ${infraFailures.reduce((sum, j) => sum + j.failureCount, 0)} failures)`,
      );
    }

    if (recommendations.length === 0) {
      console.log("✅ Everything looks good! Keep up the great work.\n");
    } else {
      recommendations.forEach((rec, i) => {
        console.log(`${i + 1}. ${rec}`);
      });
      console.log("");
    }

    console.log(
      "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n",
    );
    console.log("✅ Analysis complete!\n");
  } catch (error) {
    console.error("Error:", error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

// Run main if this file is executed directly
if (require.main === module) {
  main();
}
