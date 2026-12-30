import { AgentDefinition } from "@anthropic-ai/claude-agent-sdk";
import { REFACTORING_SUGGESTER_PROMPT } from "../prompts/refactoring-suggester.prompt";

export const  refactoringSuggesterAgent: AgentDefinition = {
  description: "Refactoring specialist,focus on high-value refactors, not tiny style comments",
  prompt: REFACTORING_SUGGESTER_PROMPT,
  tools: ['Skill' , "Grep","Read","Glob"],
  model: "inherit",
};
