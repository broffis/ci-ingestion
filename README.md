# CI Ingestion & Analysis Tool

A comprehensive TypeScript tool for analyzing CI/CD pipeline health, detecting flaky tests, and correlating technical failures with developer feedback to prioritize DevEx improvements.

## Features

✅ **Pipeline Health Summary** - Per-repo success rates, average run durations, and bottleneck identification  
✅ **Flaky Test Detection** - Identifies intermittent failures with evidence and impact estimates  
✅ **Developer Feedback Correlation** - Links technical failures with developer complaints using impact scoring  
✅ **Performance Analysis** - Identifies slowest and most unreliable jobs  
✅ **Prioritized Recommendations** - Concrete, actionable improvement suggestions  
✅ **Test-Driven Development** - 60+ comprehensive tests with full type safety

## Setup & Installation

### Prerequisites

- Node.js 16+ and npm
- TypeScript 5.x

### Installation

```bash
# Install dependencies
npm install

# Run type checking
npm run typecheck

# Run tests
npm test

# Build the project
npm run build

# Run the analysis
npm start
```

## Example Output

The tool generates a comprehensive report with 6 sections:

### 1. Pipeline Health Summary

```
⚠️ bloomerang/giving-api
   Success Rate: 84.8% (11 runs)
   Avg Run Duration: 702s (11m 41s)
   Bottleneck: integration-tests (510s)
```

### 2. Flaky Test Detection

```
🔴 integration-tests in bloomerang/giving-api
   Branch: feat/recurring-gifts
   Flakiness Rate: 66.7% (2/3 runs failed)
   Failed Runs: run-004, run-005
   Error: Connection refused: stripe-mock

⏱️ Estimated developer time wasted: ~170 minutes
```

### 3. Developer Feedback Correlation

```
1. e2e-tests in bloomerang/volunteer-portal
   Impact Score: 37 (3 complaints × 10 + 7 failures)
   Developer Complaints: 3
   Technical Failures: 7
   Teams Affected: Volunteer, Payments
```

### 4. Prioritized Recommendations

```
1. 🔥 CRITICAL: Address "e2e-tests" in bloomerang/volunteer-portal - 3 developer complaints + 7 failures
2. 🔥 HIGH PRIORITY: Fix flaky test "integration-tests" (66.7% failure rate)
3. 🔧 HIGH PRIORITY: Fix infrastructure issues with stripe-mock service (causing 7 failures)
```

## Architecture

### Core Modules

**`src/app.ts`** - Main orchestration and reporting  
**`src/runAnalyzer.ts`** - CI run history analysis and flaky test detection  
**`src/feedbackAnalyzer.ts`** - Developer feedback parsing and correlation

### Impact Score Formula

```
Impact Score = (Developer Feedback Count × 10) + Technical Failure Count
```

This heavily weights human pain points while still considering technical metrics, ensuring that jobs causing the most developer frustration get prioritized.

### Testing Strategy

Following **Test-Driven Development** principles:

- 60+ test cases with Jest + ts-jest
- Mock-based integration tests to avoid duplication
- Type-safe implementations with strict TypeScript
- Modular architecture for easy testing

```bash
# Run tests
npm test

# Run tests with coverage
npm test -- --coverage
```

## Data Analysis & Findings

### Key Patterns Identified

1. **volunteer-portal e2e tests are the #1 pain point**
   - 41.7% success rate (7/12 failures)
   - 3 developer complaints (highest)
   - Impact score: 37 (highest)
   - Average duration: 542s per run

2. **stripe-mock infrastructure is unreliable**
   - Causing 7 failures across multiple repos
   - "Connection refused" errors consistently reported
   - Affecting both giving-api and integration tests

3. **Flaky tests are costing significant time**
   - 12 flaky tests detected
   - ~170 minutes of estimated wasted developer time
   - volunteer-signup test fails intermittently on multiple branches

4. **Integration test duration is a concern**
   - Taking 8+ minutes on average
   - Developers mentioned "context-switching" in feedback
   - Some suggest running fewer tests for CSS-only changes

### Root Cause Analysis

**E2E Test Issues:**

- Volunteer-signup Cypress test fails across different branches/authors
- Same error pattern: timeout in multi-step workflow
- Likely timing/race condition rather than actual bug

**Infrastructure Problems:**

- stripe-mock container connection failures
- May need health checks or retry logic
- Affecting multiple repos and teams

**Performance Bottlenecks:**

- E2E tests: 540s average (9 minutes)
- Integration tests: 350s average (6 minutes)
- Could benefit from parallelization or test selection

## What I Would Do First (Day 1 Priority)

If I joined Bloomerang's Platform Engineering team on Monday:

### Morning (Immediate Impact)

1. **Fix the stripe-mock infrastructure issue** 🔧
   - Add proper health checks before tests run
   - Implement connection retry logic with backoff
   - Add monitoring/alerting for service availability
   - _Impact: Eliminates 7+ recurring failures_

2. **Stabilize volunteer-signup e2e test** 🔥
   - Add explicit waits for async operations
   - Review timing assumptions in test
   - Consider splitting into smaller, more reliable tests
   - _Impact: Fixes highest developer pain point_

### Afternoon (Strategic Improvements)

3. **Implement selective test execution**
   - Add GitHub Actions workflow filtering based on changed files
   - CSS-only PRs skip e2e tests, only run visual regression
   - _Impact: Reduces unnecessary 9-minute waits_

4. **Set up CI health dashboard**
   - Deploy this tool to run nightly
   - Post summary to Slack #engineering channel
   - Track improvements week-over-week
   - _Impact: Continuous visibility and accountability_

### Week 1 Goals

- Reduce volunteer-portal failure rate from 86.8% → 95%+
- Cut average integration test time from 6min → 4min
- Eliminate stripe-mock as top failure cause

## Evolution to Live GitHub Actions API

### Phase 1: API Integration

```typescript
// Fetch runs from GitHub API
const octokit = new Octokit({ auth: process.env.GITHUB_TOKEN });

async function fetchWorkflowRuns(owner: string, repo: string) {
  const { data } = await octokit.rest.actions.listWorkflowRunsForRepo({
    owner,
    repo,
    per_page: 100,
    // Add filters for date range, branch, etc.
  });
  return transformToRunHistory(data.workflow_runs);
}
```

### Phase 2: Real-Time Processing

- Set up GitHub webhook for `workflow_run` events
- Stream data to time-series database (InfluxDB/Prometheus)
- Update analysis in near real-time
- Trigger alerts on threshold violations

### Phase 3: Enhanced Features

1. **Trend Analysis** - Track metrics over time, detect regressions
2. **Cost Analysis** - Calculate compute costs per job/repo
3. **Predictive Alerts** - ML model to predict likely failures
4. **Auto-Remediation** - Automatically retry known flaky tests
5. **Pull Request Comments** - Post CI health scores on PRs

### GitHub Actions API Considerations

- **Rate Limits**: 5,000 requests/hour (authenticated)
- **Pagination**: Handle large result sets
- **Incremental Updates**: Only fetch new runs since last check
- **Caching**: Store historical data to reduce API calls
- **Authentication**: Use GitHub App for better rate limits

### Proposed Architecture

```
GitHub Webhooks → API Gateway → Lambda/Cloud Function
                                      ↓
                              Process & Analyze
                                      ↓
                    ┌─────────────────┼─────────────────┐
                    ↓                 ↓                 ↓
              Time-Series DB    Alert Service    Web Dashboard
              (Prometheus)      (PagerDuty)      (React/Next.js)
```

## Development

### Project Structure

```
src/
├── app.ts                  # Main analysis orchestration
├── runAnalyzer.ts          # CI run history analysis
├── feedbackAnalyzer.ts     # Developer feedback correlation
├── app.test.ts             # Integration tests
├── runAnalyzer.test.ts     # Run analyzer tests (30+ cases)
└── feedbackAnalyzer.test.ts # Feedback tests (20+ cases)

data/
├── workflow-definitions.json  # Expected job durations
├── run-history.json          # Historical CI runs
└── developer-feedback.json   # Team feedback

dist/                       # Compiled JavaScript output
```

### Adding New Analyzers

Follow the TDD approach:

1. Write tests first in `*.test.ts`
2. Define TypeScript interfaces
3. Implement functionality
4. Integrate into `app.ts` main() function
5. Update this README

## License

MIT
