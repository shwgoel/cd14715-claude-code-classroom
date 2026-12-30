import * as dotenv from "dotenv";
import * as fs from "node:fs/promises";
import * as path from "node:path";

import { CodeReviewOrchestrator } from "./orchestrator";
import { ReportGenerator } from "./utils/report-generator";

// Load environment variables
dotenv.config();

/**
 * Main entry point for the Claude Multi-Agent Code Review System
 *
 * Usage:
 * npm run dev -- <owner> <repo> <pr-number>
 */
async function main(): Promise<void> {

  // ==========================================
  // 1. Validate command-line arguments
  // ==========================================

  const [owner, repo, prStr, ...extraArgs] =
    process.argv.slice(2);

  if (!owner || !repo || !prStr || extraArgs.length > 0) {
    console.error(
      "❌ Invalid command-line arguments."
    );

    console.error(
      "Usage: npm run dev -- <owner> <repo> <pr-number>"
    );

    process.exitCode = 1;
    return;
  }

  // Validate GitHub owner and repository names
  const ownerPattern = /^[a-zA-Z0-9-]+$/;
  const repoPattern = /^[a-zA-Z0-9._-]+$/;

  if (
    !ownerPattern.test(owner) ||
    !repoPattern.test(repo) ||
    owner.length > 39 ||
    repo.length > 100 ||
    repo === "." ||
    repo === ".."
  ) {
    console.error(
      "❌ Invalid GitHub owner or repository name."
    );

    process.exitCode = 1;
    return;
  }

  // Convert PR number to integer
  const prNumber = Number(prStr);

  if (
    !/^[1-9]\d*$/.test(prStr) ||
    !Number.isSafeInteger(prNumber)
  ) {
    console.error(
      "❌ PR number must be a positive integer."
    );

    process.exitCode = 1;
    return;
  }

  // ==========================================
  // 2. Validate authentication
  // ==========================================

  const anthropicApiKey =
    process.env.ANTHROPIC_API_KEY?.trim();

  const awsAccessKey =
    process.env.AWS_ACCESS_KEY_ID?.trim();

  const awsSecretKey =
    process.env.AWS_SECRET_ACCESS_KEY?.trim();

  const awsRegion =
    process.env.AWS_REGION?.trim() ||
    process.env.AWS_DEFAULT_REGION?.trim();

  const useBedrock =
    process.env.CLAUDE_CODE_USE_BEDROCK === "1";

  if (useBedrock) {

    if (!awsRegion) {
      console.error(
        "❌ AWS_REGION is required for AWS Bedrock."
      );

      process.exitCode = 1;
      return;
    }

    // Supports explicit AWS credentials or IAM role/profile
    if (
      (awsAccessKey && !awsSecretKey) ||
      (!awsAccessKey && awsSecretKey)
    ) {
      console.error(
        "❌ Set both AWS_ACCESS_KEY_ID and " +
        "AWS_SECRET_ACCESS_KEY."
      );

      process.exitCode = 1;
      return;
    }

    console.log(
      "🔐 Using AWS Bedrock authentication"
    );

  } else if (anthropicApiKey) {

    console.log(
      "🔐 Using Anthropic API authentication"
    );

  } else {

    console.error(
      "❌ No authentication method configured."
    );

    console.error(`
Configure one of the following:

Option 1: Anthropic API
  ANTHROPIC_API_KEY=your_api_key

Option 2: AWS Bedrock
  CLAUDE_CODE_USE_BEDROCK=1
  AWS_REGION=us-east-1
  AWS_ACCESS_KEY_ID=your_access_key
  AWS_SECRET_ACCESS_KEY=your_secret_key

AWS Bedrock can also use an IAM role or AWS profile.
`);

    process.exitCode = 1;
    return;
  }

  // ==========================================
  // 3. Validate model configuration
  // ==========================================

  const model =
    process.env.ANTHROPIC_MODEL?.trim() ||
    process.env.CLAUDE_MODEL?.trim();

  if (!model) {

    console.error(
      "❌ ANTHROPIC_MODEL or CLAUDE_MODEL is required."
    );

    console.error(
      "Set ANTHROPIC_MODEL in your .env file."
    );

    process.exitCode = 1;
    return;
  }

  console.log(`🤖 Model: ${model}`);

  // ==========================================
  // 4. Validate GitHub configuration
  // ==========================================

  const githubToken =
    process.env.GITHUB_TOKEN?.trim();

  if (!githubToken) {

    console.error(
      "❌ GITHUB_TOKEN is required."
    );

    console.error(
      "Set GITHUB_TOKEN in your .env file."
    );

    process.exitCode = 1;
    return;
  }

  // ==========================================
  // 5. Start pull request review
  // ==========================================

  console.log("\n🚀 Starting code review...");

  console.log(`Repository: ${owner}/${repo}`);
  console.log(`Pull Request: #${prNumber}`);

  try {

    /**
     * Create orchestrator instance
     *
     * Configuration belongs in the constructor.
     */
    const orchestrator =
      new CodeReviewOrchestrator({
        model,
        githubToken,
        cwd: process.cwd(),
      });

    /**
     * Execute multi-agent review
     *
     * IMPORTANT:
     * reviewPullRequest expects three arguments,
     * not a single configuration object.
     */
    const report =
      await orchestrator.reviewPullRequest(
        owner,
        repo,
        prNumber
      );

    console.log(
      "\n✅ Orchestration completed."
    );

    // ==========================================
    // 6. Generate reports
    // ==========================================

    const reportGenerator =
      new ReportGenerator();

    const reportsDir =
      path.resolve(process.cwd(), "reports");

    // Create reports directory if missing
    await fs.mkdir(reportsDir, {
      recursive: true,
    });

    // Generate safe, unique filename
    const timestamp =
      new Date()
        .toISOString()
        .replace(/[:.]/g, "-");

    const baseFilename =
      `${owner}-${repo}-PR-${prNumber}-${timestamp}`;

    // Generate JSON report
    const jsonReport =
      reportGenerator.generateJSONReport(report);

    // Generate Markdown report
    const markdownReport =
      reportGenerator.generateMarkdownReport(report);

    // Generate HTML report
    const htmlReport =
      reportGenerator.generateHTMLReport(report);

    // Define report paths
    const jsonPath =
      path.join(
        reportsDir,
        `${baseFilename}.json`
      );

    const markdownPath =
      path.join(
        reportsDir,
        `${baseFilename}.md`
      );

    const htmlPath =
      path.join(
        reportsDir,
        `${baseFilename}.html`
      );

    // Save reports
    await Promise.all([
      fs.writeFile(
        jsonPath,
        jsonReport,
        "utf-8"
      ),

      fs.writeFile(
        markdownPath,
        markdownReport,
        "utf-8"
      ),

      fs.writeFile(
        htmlPath,
        htmlReport,
        "utf-8"
      ),
    ]);

    // ==========================================
    // 7. Display review summary
    // ==========================================

    console.log("\n📊 Review Summary");

    console.log(
      `Repository: ${report.pullRequest.owner}/${report.pullRequest.repo}`
    );

    console.log(
      `Pull Request: #${report.pullRequest.number}`
    );

    console.log(
      `Total Files Reviewed: ${report.summary.totalFiles}`
    );

    console.log(
      `Overall Code Quality Score: ${report.summary.overallScore}`
    );

    console.log(
      `Critical Issues: ${report.summary.criticalIssues}`
    );

    console.log(
      `High Priority Tests: ${report.summary.highPriorityTests}`
    );

    console.log(
      `Refactoring Opportunities: ${report.summary.refactoringOpportunities}`
    );

    console.log(
      `Total Recommendations: ${report.recommendations.length}`
    );

    console.log(
      `Analysis Duration: ${report.metadata.duration} ms`
    );

    console.log("\n📁 Generated Reports:");

    console.log(`JSON: ${jsonPath}`);
    console.log(`Markdown: ${markdownPath}`);
    console.log(`HTML: ${htmlPath}`);

    console.log(
      "\n✅ Code review completed successfully."
    );

  } catch (error) {

    // ==========================================
    // 8. Handle errors
    // ==========================================

    const errorMessage =
      error instanceof Error
        ? error.message
        : String(error);

    console.error(
      "\n❌ Code review failed:",
      errorMessage
    );

    process.exitCode = 1;
  }
}

// Execute application
main().catch((error) => {

  console.error(
    "❌ Unexpected application error:",
    error instanceof Error
      ? error.message
      : String(error)
  );

  process.exitCode = 1;
});