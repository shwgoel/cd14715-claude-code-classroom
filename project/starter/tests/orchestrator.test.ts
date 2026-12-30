import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
} from 'vitest';

import { query } from '@anthropic-ai/claude-agent-sdk';

import {
  CodeReviewOrchestrator,
  ReviewReportSchema,
} from '../src/orchestrator';

/**
 * Mock Claude Agent SDK
 */
vi.mock('@anthropic-ai/claude-agent-sdk', () => ({
  query: vi.fn(),
}));

/**
 * Mock orchestrator prompt
 */
vi.mock('./prompts/orchestrator-prompt', () => ({
  ORCHESTRATOR_PROMPT:
    'Coordinate security, performance and maintainability reviews.',
}));

/**
 * Mock subagent prompts
 */
vi.mock('./prompts/security-prompt', () => ({
  SECURITY_PROMPT:
    'Analyze security vulnerabilities.',
}));

vi.mock('./prompts/performance-prompt', () => ({
  PERFORMANCE_PROMPT:
    'Analyze performance issues.',
}));

vi.mock('./prompts/maintainability-prompt', () => ({
  MAINTAINABILITY_PROMPT:
    'Analyze maintainability issues.',
}));

const mockedQuery = vi.mocked(query);

/**
 * Mock review findings
 */
const securityFinding = {
  category: 'security',
  severity: 'high',
  title: 'SQL Injection',
  description: 'Unsafe SQL query construction.',
  file: 'src/database.ts',
  line: 42,
  recommendation: 'Use parameterized queries.',
};

const performanceFinding = {
  category: 'performance',
  severity: 'medium',
  title: 'Inefficient Loop',
  description: 'Nested loop increases time complexity.',
  file: 'src/service.ts',
  line: 25,
  recommendation: 'Use a Map for efficient lookup.',
};

const maintainabilityFinding = {
  category: 'maintainability',
  severity: 'low',
  title: 'Duplicate Code',
  description: 'Repeated logic exists.',
  file: 'src/utils.ts',
  line: 18,
  recommendation: 'Extract reusable function.',
};

/**
 * Mock successful review report
 */
const mockReviewReport = {
  repository: 'test-owner/test-repo',
  pullRequestNumber: 123,
  summary: 'Code review completed successfully.',

  findings: [
    securityFinding,
    performanceFinding,
    maintainabilityFinding,
  ],

  agents: [
    {
      agent: 'security-reviewer',
      status: 'success',
      summary: 'Security review completed.',
      findings: [securityFinding],
      error: null,
    },
    {
      agent: 'performance-reviewer',
      status: 'success',
      summary: 'Performance review completed.',
      findings: [performanceFinding],
      error: null,
    },
    {
      agent: 'maintainability-reviewer',
      status: 'success',
      summary: 'Maintainability review completed.',
      findings: [maintainabilityFinding],
      error: null,
    },
  ],

  totalFindings: 3,
  overallStatus: 'issues_found',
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
    vi.clearAllMocks();

    orchestrator = new CodeReviewOrchestrator({
      githubToken: 'test-github-token',
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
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

    /**
     * Requires rate-limit support in OrchestratorOptions.
     */
    it.skip(
      'should accept custom rate limit configuration',
      () => {
        // Enable after implementing rateLimit options
        // and injecting a rate limiter.
      }
    );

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

      expect(queryArguments.options?.maxTurns).toBe(
        15
      );

      expect(
        queryArguments.options?.maxBudgetUsd
      ).toBe(2);
    });
  });

  /**
   * REVIEW PULL REQUEST TESTS
   */
  describe('reviewPullRequest', () => {

    it('should fetch PR files from GitHub MCP', async () => {

      mockSuccessfulQuery();

      await orchestrator.reviewPullRequest(
        'test-owner',
        'test-repo',
        123
      );

      expect(mockedQuery).toHaveBeenCalledTimes(1);

      const queryArguments =
        mockedQuery.mock.calls[0][0];

      /**
       * Verify GitHub MCP is configured.
       */
      expect(
        queryArguments.options?.mcpServers
      ).toHaveProperty('github');

      /**
       * Verify GitHub tools are available.
       */
      expect(
        queryArguments.options?.allowedTools
      ).toContain('mcp__github__*');

      /**
       * Verify PR information is passed.
       */
      expect(queryArguments.prompt).toContain(
        'test-owner'
      );

      expect(queryArguments.prompt).toContain(
        'test-repo'
      );

      expect(queryArguments.prompt).toContain(
        '123'
      );
    });

    it('should spawn all 3 subagents in parallel', async () => {

      mockSuccessfulQuery();

      await orchestrator.reviewPullRequest(
        'test-owner',
        'test-repo',
        123
      );

      const queryArguments =
        mockedQuery.mock.calls[0][0];

      const agents =
        queryArguments.options?.agents;

      expect(agents).toBeDefined();

      expect(Object.keys(agents || {})).toHaveLength(
        3
      );

      expect(agents).toHaveProperty(
        'security-reviewer'
      );

      expect(agents).toHaveProperty(
        'performance-reviewer'
      );

      expect(agents).toHaveProperty(
        'maintainability-reviewer'
      );

      /**
       * Verify delegation tool is enabled.
       */
      expect(
        queryArguments.options?.allowedTools
      ).toEqual(
        expect.arrayContaining([
          'Task',
        ])
      );

      /**
       * Verify parallel execution instruction.
       */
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

      expect(result).toBeDefined();

      expect(result.repository).toBe(
        'test-owner/test-repo'
      );

      expect(result.pullRequestNumber).toBe(123);

      expect(result.totalFindings).toBe(3);

      expect(result.findings).toHaveLength(3);

      expect(result.agents).toHaveLength(3);

      expect(result.overallStatus).toBe(
        'issues_found'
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

      const result =
        await orchestrator.reviewPullRequest(
          'test-owner',
          'test-repo',
          123
        );

      expect(result.overallStatus).toBe('failed');

      expect(result.totalFindings).toBe(0);
    });

    it('should handle SDK execution failure', async () => {

      mockFailedQuery();

      const result =
        await orchestrator.reviewPullRequest(
          'test-owner',
          'test-repo',
          123
        );

      expect(result.overallStatus).toBe('failed');

      expect(result.findings).toHaveLength(0);
    });

    it('should remove duplicate findings', async () => {

      mockSuccessfulQuery({
        ...mockReviewReport,

        findings: [
          securityFinding,
          securityFinding,
          performanceFinding,
          maintainabilityFinding,
        ],

        totalFindings: 4,
      });

      const result =
        await orchestrator.reviewPullRequest(
          'test-owner',
          'test-repo',
          123
        );

      expect(result.totalFindings).toBe(3);

      expect(result.findings).toHaveLength(3);
    });

    it('should handle empty findings', async () => {

      const emptyReport = {
        ...mockReviewReport,

        findings: [],

        agents: mockReviewReport.agents.map(
          agent => ({
            ...agent,
            findings: [],
          })
        ),

        totalFindings: 0,

        overallStatus: 'passed',
      };

      mockSuccessfulQuery(emptyReport);

      const result =
        await orchestrator.reviewPullRequest(
          'test-owner',
          'test-repo',
          123
        );

      expect(result.totalFindings).toBe(0);

      expect(result.overallStatus).toBe('passed');
    });

    it('should handle partial agent failure', async () => {

      const partialReport = {
        ...mockReviewReport,

        agents: [
          mockReviewReport.agents[0],

          {
            ...mockReviewReport.agents[1],
            status: 'failed',
            findings: [],
            error: 'Agent timeout',
          },

          mockReviewReport.agents[2],
        ],

        overallStatus: 'partial',
      };

      mockSuccessfulQuery(partialReport);

      const result =
        await orchestrator.reviewPullRequest(
          'test-owner',
          'test-repo',
          123
        );

      expect(result.overallStatus).toBe('partial');

      expect(result.findings.length).toBeGreaterThan(0);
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

  });

  /**
   * INTEGRATION TEST
   *
   * Requires real API credentials.
   * Skipped by default.
   */
  describe('Integration', () => {

    it.skip(
      'should review a real small PR',
      async () => {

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

        /**
         * Replace with a suitable public PR.
         */
        const result =
          await realOrchestrator.reviewPullRequest(
            'octocat',
            'Hello-World',
            1
          );

        expect(result).toBeDefined();

        expect(
          result.overallStatus
        ).not.toBe('failed');

        expect(
          result.repository
        ).toBe('octocat/Hello-World');
      }
    );

  });

});