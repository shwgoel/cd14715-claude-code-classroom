import { AgentDefinition } from "@anthropic-ai/claude-agent-sdk";
import { TEST_COVERAGE_ANALYZER_PROMPT } from "../prompts/test-coverage-analyzer.prompt";

export const  testCoverageAnalyzerAgent: AgentDefinition = {
  description: "Analyzes source code and existin test suites",
  prompt: TEST_COVERAGE_ANALYZER_PROMPT,
  tools: ['Skill' , "Grep","Read","Glob"],
  model: "inherit",
};
