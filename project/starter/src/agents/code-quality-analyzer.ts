import { AgentDefinition } from "@anthropic-ai/claude-agent-sdk";
import { CODE_QUALITY_ANALYZER_PROMPT } from "../prompts/code-quality-analyzer.prompt";

export const  codeQualityAnalyzerAgent: AgentDefinition = {
  description: "Code Qulatiy analyzer which analyzes code for security vulnerabilites,perforamce.",
  prompt: CODE_QUALITY_ANALYZER_PROMPT,
  tools: ['Skill' , "Grep","Read","Glob"],
  model: "inherit",
};
