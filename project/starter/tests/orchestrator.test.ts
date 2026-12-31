import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
} from 'vitest';

import { query } from '@anthropic-ai/claude-agent-sdk';

import {
  CodeReviewOrchestrator,
} from '../src/orchestrator';

import {
  ReviewReportSchema,
  ReviewReportJSONSchema,
  type ReviewReport,
} from '../src/types/report-types';

import { zodToJsonSchema } from 'zod-to-json-schema';

/**
 * Mock Claude Agent SDK
 */
vi.mock('@anthropic-ai/claude-agent-sdk', () => ({
  query: vi.fn(),
}));

const mockedQuery = vi.mocked(query);

/**
 * Mock successful review report.
 *
 * Uses the actual ReviewReportSchema.
 */
const mockReviewReport: ReviewReport = {
  pullRequest: {
    owner: 'test-owner',
    repo: 'test-repo',
    number: 123,
  },

  fileReviews: [],

  summary: {
    totalFiles: 0,
    overallScore: 85,
    criticalIssues: 0,
    highPriorityTests: 0,
    refactoringOpportunities: 0,
  },

  recommendations: [
    {
      priority: 'medium',
      category: 'Code Quality',
      description: 'Improve code maintainability.',
      files: ['src/service.ts'],
    },
  ],

  metadata: {
    analyzedAt: '2026-12-31T10:00:00.000Z',
    duration: 1000,
    agentVersions: {
      'code-quality-analyzer': '1.0.0',
      'test-coverage-analyzer': '1.0.0',
      'refactoring-suggester': '1.0.0',
    },
  },
};

/**
 * Mock successful SDK response
 */
function mockSuccessfulQuery(
  structuredOutput: unknown = mockReviewReport
): void {
  mockedQuery.mockImplementation(
    (() => ({
      async *[Symbol.asyncIterator]() {
        yield {
          type: 'result',
          subtype: 'success',
          is_error: false,
          structured_output: structuredOutput,
        };
      },
    })) as typeof query
  );
}

/**
 * Mock failed SDK response
 */
function mockFailedQuery(): void {
  mockedQuery.mockImplementation(
    (() => ({
      async *[Symbol.asyncIterator]() {
        yield {
          type: 'result',
          subtype: 'error_during_execution',
          is_error: true,
        };
      },
    })) as typeof query
  );
}

/**
 * CodeReviewOrchestrator Tests
 */
describe('CodeReviewOrchestrator', () => {
  let orchestrator: CodeReviewOrchestrator;

  beforeEach(() => {
    vi.resetAllMocks();

    orchestrator = new CodeReviewOrchestrator({
      githubToken: 'test-github-token',
    });
  });

  /**
   * CONFIGURATION TESTS
   */
  describe('Configuration', () => {
    it('should initialize with default options', async () => {
      mockSuccessfulQuery();

      const defaultOrchestrator =
        new CodeReviewOrchestrator({
          githubToken: 'test-github-token',
        });

      expect(defaultOrchestrator).toBeInstanceOf(
        CodeReviewOrchestrator
      );

      await defaultOrchestrator.reviewPullRequest(
        'test-owner',
        'test-repo',
        123
      );

      expect(mockedQuery).toHaveBeenCalledTimes(1);

      const queryArguments =
        mockedQuery.mock.calls[0][0];

      expect(queryArguments.options?.maxTurns).toBe(30);

      expect(
        queryArguments.options?.maxBudgetUsd
      ).toBe(5);
    });

    it('should accept custom SDK configuration', async () => {
      mockSuccessfulQuery();

      const customOrchestrator =
        new CodeReviewOrchestrator({
          githubToken: 'test-github-token',
          model: 'custom-model',
          maxTurns: 15,
          maxBudgetUsd: 2,
        });

      await customOrchestrator.reviewPullRequest(
        'test-owner',
        'test-repo',
        123
      );

      const queryArguments =
        mockedQuery.mock.calls[0][0];

      expect(queryArguments.options?.model).toBe(
        'custom-model'
      );

      expect(queryArguments.options?.maxTurns).toBe(15);

      expect(
        queryArguments.options?.maxBudgetUsd
      ).toBe(2);
    });

    it.skip(
      'should accept custom rate limit configuration',
      () => {
        // Enable after rate-limit options are added
        // to OrchestratorOptions.
      }
    );

    it('should configure GitHub and ESLint MCP servers', async () => {
      mockSuccessfulQuery();

      await orchestrator.reviewPullRequest(
        'test-owner',
        'test-repo',
        123
      );

      const options =
        mockedQuery.mock.calls[0][0].options;

      expect(options?.mcpServers).toHaveProperty('github');

      expect(options?.mcpServers).toHaveProperty('eslint');

      expect(options?.allowedTools).toContain(
        'mcp__github__*'
      );

      expect(options?.allowedTools).toContain(
        'mcp__eslint__*'
      );
    });
  });

  /**
   * REVIEW PULL REQUEST TESTS
   */
  describe('reviewPullRequest', () => {
    it('should configure GitHub MCP to retrieve PR files', async () => {
      mockSuccessfulQuery();

      await orchestrator.reviewPullRequest(
        'test-owner',
        'test-repo',
        123
      );

      expect(mockedQuery).toHaveBeenCalledTimes(1);

      const queryArguments =
        mockedQuery.mock.calls[0][0];

      expect(
        queryArguments.options?.mcpServers
      ).toHaveProperty('github');

      expect(queryArguments.prompt).toContain(
        'test-owner'
      );

      expect(queryArguments.prompt).toContain(
        'test-repo'
      );

      expect(queryArguments.prompt).toContain('123');

      expect(queryArguments.prompt).toContain(
        'Changed files'
      );
    });

    it('should register all 3 subagents for parallel analysis', async () => {
      mockSuccessfulQuery();

      await orchestrator.reviewPullRequest(
        'test-owner',
        'test-repo',
        123
      );

      const queryArguments =
        mockedQuery.mock.calls[0][0];

      const agents = queryArguments.options?.agents;

      expect(agents).toBeDefined();

      expect(Object.keys(agents ?? {})).toHaveLength(3);

      expect(agents).toHaveProperty(
        'code-quality-analyzer'
      );

      expect(agents).toHaveProperty(
        'test-coverage-analyzer'
      );

      expect(agents).toHaveProperty(
        'refactoring-suggester'
      );

      expect(
        queryArguments.options?.allowedTools
      ).toEqual(
        expect.arrayContaining(['Task', 'Agent'])
      );

      expect(queryArguments.prompt).toContain(
        'concurrently'
      );
    });

    it('should aggregate results into ReviewReport', async () => {
      mockSuccessfulQuery();

      const result =
        await orchestrator.reviewPullRequest(
          'test-owner',
          'test-repo',
          123
        );

      expect(result.pullRequest).toEqual({
        owner: 'test-owner',
        repo: 'test-repo',
        number: 123,
      });

      expect(result.fileReviews).toEqual([]);

      expect(result.summary.totalFiles).toBe(0);

      expect(result.summary.overallScore).toBe(85);

      expect(result.recommendations).toHaveLength(1);

      expect(result.metadata.agentVersions).toHaveProperty(
        'code-quality-analyzer'
      );
    });

    it('should validate output with Zod schema', async () => {
      mockSuccessfulQuery();

      const result =
        await orchestrator.reviewPullRequest(
          'test-owner',
          'test-repo',
          123
        );

      const validation =
        ReviewReportSchema.safeParse(result);

      expect(validation.success).toBe(true);
    });

    it('should reject invalid structured output', async () => {
      mockSuccessfulQuery({
        invalid: 'response',
      });

      await expect(
        orchestrator.reviewPullRequest(
          'test-owner',
          'test-repo',
          123
        )
      ).rejects.toThrow();
    });

    it('should handle SDK execution failure', async () => {
      mockFailedQuery();

      await expect(
        orchestrator.reviewPullRequest(
          'test-owner',
          'test-repo',
          123
        )
      ).rejects.toThrow(
        'Agent execution failed: error_during_execution'
      );
    });

    it('should handle missing structured output', async () => {
      mockSuccessfulQuery(null);

      await expect(
        orchestrator.reviewPullRequest(
          'test-owner',
          'test-repo',
          123
        )
      ).rejects.toThrow(
        'Claude did not return structured review output.'
      );
    });

    it('should handle empty file reviews', async () => {
      mockSuccessfulQuery({
        ...mockReviewReport,
        fileReviews: [],
      });

      const result =
        await orchestrator.reviewPullRequest(
          'test-owner',
          'test-repo',
          123
        );

      expect(result.fileReviews).toHaveLength(0);

      expect(result.summary.totalFiles).toBe(0);
    });

    it('should handle empty recommendations', async () => {
      mockSuccessfulQuery({
        ...mockReviewReport,
        recommendations: [],
      });

      const result =
        await orchestrator.reviewPullRequest(
          'test-owner',
          'test-repo',
          123
        );

      expect(result.recommendations).toHaveLength(0);
    });

    it('should normalize pull request metadata', async () => {
      mockSuccessfulQuery({
        ...mockReviewReport,

        pullRequest: {
          owner: 'wrong-owner',
          repo: 'wrong-repo',
          number: 999,
        },
      });

      const result =
        await orchestrator.reviewPullRequest(
          'test-owner',
          'test-repo',
          123
        );

      expect(result.pullRequest).toEqual({
        owner: 'test-owner',
        repo: 'test-repo',
        number: 123,
      });
    });

    it('should reject invalid PR number', async () => {
      await expect(
        orchestrator.reviewPullRequest(
          'test-owner',
          'test-repo',
          0
        )
      ).rejects.toThrow(
        'Pull request number must be a positive integer.'
      );

      expect(mockedQuery).not.toHaveBeenCalled();
    });

    it('should reject negative PR number', async () => {
      await expect(
        orchestrator.reviewPullRequest(
          'test-owner',
          'test-repo',
          -1
        )
      ).rejects.toThrow();
    });

    it('should reject decimal PR number', async () => {
      await expect(
        orchestrator.reviewPullRequest(
          'test-owner',
          'test-repo',
          12.5
        )
      ).rejects.toThrow();
    });

    it('should reject missing repository owner', async () => {
      await expect(
        orchestrator.reviewPullRequest(
          '',
          'test-repo',
          123
        )
      ).rejects.toThrow(
        'Repository owner is required.'
      );
    });

    it('should reject missing repository name', async () => {
      await expect(
        orchestrator.reviewPullRequest(
          'test-owner',
          '',
          123
        )
      ).rejects.toThrow(
        'Repository name is required.'
      );
    });
  });

  /**
   * SCHEMA VALIDATION TESTS
   */
  describe('ReviewReportSchema', () => {
    it('should accept a valid review report', () => {
      const result =
        ReviewReportSchema.safeParse(mockReviewReport);

      expect(result.success).toBe(true);
    });

    it('should reject missing pullRequest', () => {
      const { pullRequest, ...invalidReport } =
        mockReviewReport;

      const result =
        ReviewReportSchema.safeParse(invalidReport);

      expect(result.success).toBe(false);
    });

    it('should reject invalid recommendation priority', () => {
      const result = ReviewReportSchema.safeParse({
        ...mockReviewReport,

        recommendations: [
          {
            priority: 'urgent',
            category: 'Security',
            description: 'Fix vulnerability',
            files: ['src/app.ts'],
          },
        ],
      });

      expect(result.success).toBe(false);
    });

    it('should reject invalid summary values', () => {
      const result = ReviewReportSchema.safeParse({
        ...mockReviewReport,

        summary: {
          ...mockReviewReport.summary,
          totalFiles: 'invalid',
        },
      });

      expect(result.success).toBe(false);
    });

    it('should accept empty arrays', () => {
      const result = ReviewReportSchema.safeParse({
        ...mockReviewReport,
        fileReviews: [],
        recommendations: [],
      });

      expect(result.success).toBe(true);
    });

    it('should accept boundary numeric values', () => {
      const result = ReviewReportSchema.safeParse({
        ...mockReviewReport,

        summary: {
          totalFiles: 0,
          overallScore: 0,
          criticalIssues: 0,
          highPriorityTests: 0,
          refactoringOpportunities: 0,
        },
      });

      expect(result.success).toBe(true);
    });
  });

  /**
   * JSON SCHEMA EXPORT TESTS
   */
  describe('JSON Schema export', () => {
    it('should export ReviewReportJSONSchema', () => {
      expect(ReviewReportJSONSchema).toBeDefined();

      expect(ReviewReportJSONSchema).toHaveProperty(
        'type',
        'object'
      );
    });

    it('should contain required report properties', () => {
      const properties =
        ReviewReportJSONSchema.properties as
          Record<string, unknown>;

      expect(properties).toHaveProperty('pullRequest');

      expect(properties).toHaveProperty('fileReviews');

      expect(properties).toHaveProperty('summary');

      expect(properties).toHaveProperty(
        'recommendations'
      );

      expect(properties).toHaveProperty('metadata');
    });

    it('should be JSON serializable', () => {
      const serialized =
        JSON.stringify(ReviewReportJSONSchema);

      expect(serialized).toBeTruthy();

      expect(() =>
        JSON.parse(serialized)
      ).not.toThrow();
    });

    it('should generate JSON Schema from Zod', () => {
      const jsonSchema = zodToJsonSchema(
        ReviewReportSchema,
        {
          $refStrategy: 'root',
        }
      );

      expect(jsonSchema).toBeDefined();

      expect(jsonSchema.type).toBe('object');
    });

    it('should configure SDK structured output', async () => {
      mockSuccessfulQuery();

      await orchestrator.reviewPullRequest(
        'test-owner',
        'test-repo',
        123
      );

      const options =
        mockedQuery.mock.calls[0][0].options;

      expect(options?.outputFormat?.type).toBe(
        'json_schema'
      );

      expect(options?.outputFormat).toEqual({
        type: 'json_schema',
        schema: ReviewReportJSONSchema,
      });
    });
  });

  /**
   * INTEGRATION TEST
   *
   * Skipped because it requires actual API credentials.
   */
  describe('Integration', () => {
    it.skip('should review a real small PR', async () => {
      const githubToken =
        process.env.GITHUB_TOKEN;

      if (!githubToken) {
        throw new Error(
          'GITHUB_TOKEN is required.'
        );
      }

      const realOrchestrator =
        new CodeReviewOrchestrator({
          githubToken,
          maxTurns: 30,
          maxBudgetUsd: 5,
        });

      const result =
        await realOrchestrator.reviewPullRequest(
          'octocat',
          'Hello-World',
          1
        );

      expect(result).toBeDefined();

      expect(result.pullRequest).toEqual({
        owner: 'octocat',
        repo: 'Hello-World',
        number: 1,
      });

      expect(
        ReviewReportSchema.safeParse(result).success
      ).toBe(true);
    });
  });
});