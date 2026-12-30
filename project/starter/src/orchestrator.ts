import {
  query,
  type AgentDefinition,
  type Options,
} from '@anthropic-ai/claude-agent-sdk';

import {
  ReviewReportSchema,
  ReviewReportJSONSchema,
  type ReviewReport,
} from './types/report-types';

import { ORCHESTRATOR_PROMPT } from './prompts/orchestrator.prompt';

import {
  CODE_QUALITY_ANALYZER_PROMPT,
} from './prompts/code-quality-analyzer.prompt';

import {
  TEST_COVERAGE_ANALYZER_PROMPT,
} from './prompts/test-coverage-analyzer.prompt';

import {
  REFACTORING_SUGGESTER_PROMPT,
} from './prompts/refactoring-suggester.prompt';

/**
 * Orchestrator configuration options
 */
export interface OrchestratorOptions {
  model?: string;
  maxTurns?: number;
  maxBudgetUsd?: number;

  githubToken?: string;
  githubCommand?: string;
  githubArgs?: string[];

  eslintCommand?: string;
  eslintArgs?: string[];

  cwd?: string;
}

/**
 * Main Code Review Orchestrator
 *
 * Coordinates:
 *
 * 1. Code Quality Analyzer
 * 2. Test Coverage Analyzer
 * 3. Refactoring Suggester
 *
 * Aggregates results into ReviewReport.
 */
export class CodeReviewOrchestrator {

  private readonly options: OrchestratorOptions;

  private readonly expectedAgents = [
    'code-quality-analyzer',
    'test-coverage-analyzer',
    'refactoring-suggester',
  ] as const;

  constructor(options: OrchestratorOptions = {}) {

    this.options = {
      model:
        process.env.CLAUDE_MODEL ||
        'claude-sonnet-4-5',

      maxTurns: 30,

      maxBudgetUsd: 5,

      githubToken:
        process.env.GITHUB_TOKEN,

      githubCommand: 'npx',

      githubArgs: [
        '-y',
        '@modelcontextprotocol/server-github',
      ],

      eslintCommand: 'npx',

      eslintArgs: [
        '-y',
        '@eslint/mcp',
      ],

      cwd: process.cwd(),

      ...options,
    };
  }

  /**
   * Configure GitHub and ESLint MCP servers
   */
  private configureMcpServers(): Options['mcpServers'] {

    return {
      github: {
        type: 'stdio',

        command: this.options.githubCommand!,

        args: this.options.githubArgs!,

        env: {
          ...process.env,

          GITHUB_PERSONAL_ACCESS_TOKEN:
            this.options.githubToken || '',
        },
      },

      eslint: {
        type: 'stdio',

        command: this.options.eslintCommand!,

        args: this.options.eslintArgs!,
      },
    };
  }

  /**
   * Register three specialized subagents
   */
  private configureSubagents(): Record<
    string,
    AgentDefinition
  > {

    return {

      /**
       * Code Quality Analyzer
       */
      'code-quality-analyzer': {

        description:
          'Analyzes code quality, security, performance and maintainability.',

        prompt: CODE_QUALITY_ANALYZER_PROMPT,

        tools: [
          'Read',
          'Grep',
          'Glob',
          'mcp__github__*',
          'mcp__eslint__*',
        ],

        model: 'sonnet',
      },

      /**
       * Test Coverage Analyzer
       */
      'test-coverage-analyzer': {

        description:
          'Analyzes test coverage, missing tests and testing gaps.',

        prompt: TEST_COVERAGE_ANALYZER_PROMPT,

        tools: [
          'Read',
          'Grep',
          'Glob',
          'mcp__github__*',
        ],

        model: 'sonnet',
      },

      /**
       * Refactoring Suggester
       */
      'refactoring-suggester': {

        description:
          'Identifies refactoring opportunities and code improvements.',

        prompt: REFACTORING_SUGGESTER_PROMPT,

        tools: [
          'Read',
          'Grep',
          'Glob',
          'mcp__github__*',
          'mcp__eslint__*',
        ],

        model: 'sonnet',
      },
    };
  }

  /**
   * Build PR-specific prompt
   *
   * General orchestration instructions are defined
   * in ORCHESTRATOR_PROMPT.
   */
  private buildReviewPrompt(
    owner: string,
    repo: string,
    prNumber: number
  ): string {

    return `
Review the following GitHub pull request.

Repository Owner: ${owner}
Repository Name: ${repo}
Pull Request Number: ${prNumber}

Follow the ORCHESTRATOR_PROMPT system instructions.

Use GitHub MCP to retrieve:

1. Pull request details
2. Changed files
3. Code differences
4. Relevant test files

Delegate the analysis to these three subagents:

1. code-quality-analyzer
2. test-coverage-analyzer
3. refactoring-suggester

Run independent analyses concurrently when possible.

Each subagent must analyze the relevant changed files.

Aggregate results for each changed file into:

fileReviews:
- file
- codeQuality
- testCoverage
- refactorings

Use the schemas provided for each analysis result.

Generate the summary containing:

- totalFiles
- overallScore
- criticalIssues
- highPriorityTests
- refactoringOpportunities

Generate prioritized recommendations.

Include metadata:

- analyzedAt
- duration
- agentVersions

Return the final result matching ReviewReportSchema.

Do not fabricate findings, scores, or coverage metrics.

If a subagent fails, do not invent its analysis.
Report the failure rather than returning a misleading
complete review.
`;
  }

  /**
   * Validate PR input
   */
  private validateInput(
    owner: string,
    repo: string,
    prNumber: number
  ): void {

    if (
      typeof owner !== 'string' ||
      !owner.trim()
    ) {
      throw new Error(
        'Repository owner is required.'
      );
    }

    if (
      typeof repo !== 'string' ||
      !repo.trim()
    ) {
      throw new Error(
        'Repository name is required.'
      );
    }

    if (
      !Number.isSafeInteger(prNumber) ||
      prNumber <= 0
    ) {
      throw new Error(
        'Pull request number must be a positive integer.'
      );
    }
  }

  /**
   * Validate and normalize the final report.
   *
   * Uses the actual ReviewReportSchema.
   */
  private aggregateReport(
    report: ReviewReport,
    owner: string,
    repo: string,
    prNumber: number
  ): ReviewReport {

    /**
     * Normalize PR metadata
     */
    const normalizedReport: ReviewReport = {
      ...report,

      pullRequest: {
        owner,
        repo,
        number: prNumber,
      },
    };

    /**
     * Ensure file reviews contain unique file names.
     */
    const reviewedFiles = new Set<string>();

    for (const fileReview of normalizedReport.fileReviews) {

      if (reviewedFiles.has(fileReview.file)) {
        throw new Error(
          `Duplicate file review: ${fileReview.file}`
        );
      }

      reviewedFiles.add(fileReview.file);
    }

    /**
     * Ensure summary total matches actual reviews.
     */
    normalizedReport.summary.totalFiles =
      normalizedReport.fileReviews.length;

    /**
     * Validate the final report against the
     * actual Zod schema.
     */
    return ReviewReportSchema.parse(normalizedReport);
  }

  /**
   * Review a pull request using subagent analysis
   *
   * @param owner Repository owner
   * @param repo Repository name
   * @param prNumber Pull request number
   *
   * @returns Complete ReviewReport
   */
  async reviewPullRequest(
    owner: string,
    repo: string,
    prNumber: number
  ): Promise<ReviewReport> {

    /**
     * Validate input
     */
    this.validateInput(
      owner,
      repo,
      prNumber
    );

    if (!this.options.githubToken) {
      throw new Error(
        'GITHUB_TOKEN is not configured.'
      );
    }

    const startTime = Date.now();

    console.log(
      `Starting review: ${owner}/${repo}#${prNumber}`
    );

    try {

      /**
       * Configure Claude Agent SDK
       */
      const sdkOptions: Options = {

        model: this.options.model,

        maxTurns: this.options.maxTurns,

        maxBudgetUsd:
          this.options.maxBudgetUsd,

        cwd: this.options.cwd,

        /**
         * Centralized orchestrator prompt
         */
        systemPrompt: ORCHESTRATOR_PROMPT,

        /**
         * MCP servers
         */
        mcpServers:
          this.configureMcpServers(),

        /**
         * Register all three subagents
         */
        agents:
          this.configureSubagents(),

        /**
         * Enable delegation and MCP tools
         */
        allowedTools: [
          'Task',
          'Agent',
          'Read',
          'Grep',
          'Glob',
          'mcp__github__*',
          'mcp__eslint__*',
        ],

        /**
         * Structured output using the existing
         * exported ReviewReportJSONSchema.
         */
        outputFormat: {
          type: 'json_schema',

          schema: ReviewReportJSONSchema,
        },
      };

      /**
       * Execute Claude Agent SDK query
       */
      const response = query({
        prompt: this.buildReviewPrompt(
          owner,
          repo,
          prNumber
        ),

        options: sdkOptions,
      });

      let structuredOutput: unknown = null;

      /**
       * Process SDK streaming messages
       */
      for await (const message of response) {

        if (message.type !== 'result') {
          continue;
        }

        if (
          message.subtype === 'success' &&
          !message.is_error
        ) {

          structuredOutput =
            message.structured_output;

        } else {

          throw new Error(
            `Agent execution failed: ${message.subtype}`
          );
        }
      }

      /**
       * Verify structured output exists
       */
      if (!structuredOutput) {
        throw new Error(
          'Claude did not return structured review output.'
        );
      }

      /**
       * Validate using the actual report schema
       */
      const validatedReport =
        ReviewReportSchema.parse(
          structuredOutput
        );

      /**
       * Aggregate and normalize results
       */
      const finalReport =
        this.aggregateReport(
          validatedReport,
          owner,
          repo,
          prNumber
        );

      /**
       * Record actual orchestration duration.
       *
       * Duration is measured in milliseconds.
       */
      finalReport.metadata.duration =
        Date.now() - startTime;

      /**
       * Validate again after updating metadata
       */
      const result =
        ReviewReportSchema.parse(finalReport);

      console.log(
        `Review completed: ${owner}/${repo}#${prNumber}`
      );

      return result;

    } catch (error) {

      console.error(
        'Code review orchestration failed:',
        error
      );

      /**
       * The current ReviewReportSchema does not
       * support a failure or partial status.
       *
       * Throw instead of fabricating a successful
       * review report.
       */
      throw error;
    }
  }
}