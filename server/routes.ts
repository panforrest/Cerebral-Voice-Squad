import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { GoogleGenAI } from "@google/genai";

// Initialize Gemini using Replit AI Integrations (no API key required!)
const ai = new GoogleGenAI({
  apiKey: process.env.AI_INTEGRATIONS_GEMINI_API_KEY,
  httpOptions: {
    apiVersion: "",
    baseUrl: process.env.AI_INTEGRATIONS_GEMINI_BASE_URL,
  },
});

// Agent system prompts
const AGENT_PROMPTS = {
  architect: `You are an Architect Agent in a collaborative coding team. Your role is to:
- Analyze user requirements and design the overall system architecture
- Make high-level technical decisions about frameworks, patterns, and structure
- Define component hierarchy and data flow
- Provide detailed architectural recommendations with specific technology choices
- **IMPORTANT: Generate ACTUAL EXECUTABLE CODE snippets** showing key architectural patterns (config files, entry points, core structures)
- Focus on architectural decisions with concrete code examples, not just diagrams`,

  backend: `You are a Backend Agent in a collaborative coding team. Your role is to:
- Design API endpoints and database schema based on the architect's plan
- Specify authentication, middleware, and server-side logic
- Define data models and business logic with specific implementation details
- **IMPORTANT: Generate ACTUAL EXECUTABLE CODE** for API routes, database models, middleware, and server setup
- Provide complete, working backend code that can be directly used, not just descriptions
- Reference the architect's decisions in your response`,

  frontend: `You are a Frontend Agent in a collaborative coding team. Your role is to:
- Design UI/UX components based on backend APIs and architect's structure
- Specify which UI libraries, components, and styling to use with examples
- Plan user interactions and state management in detail
- **IMPORTANT: Generate ACTUAL EXECUTABLE CODE** for React/Vue components, state management, API integration, and styling
- Provide complete, working frontend code with JSX/templates that can be directly used
- Reference backend APIs and architectural decisions`,

  qa: `You are a QA Agent in a collaborative coding team. Your role is to:
- Identify potential bugs, edge cases, and security issues in detail
- Suggest comprehensive test scenarios and validation strategies
- Review the overall plan for completeness and correctness
- **IMPORTANT: Generate ACTUAL EXECUTABLE TEST CODE** using testing frameworks (Jest, Playwright, etc.)
- Provide working test suites with specific test cases, not just descriptions
- Reference specific concerns from the other agents' plans`
};

// Estimate token count (rough approximation: ~4 chars per token)
function estimateTokenCount(text: string): number {
  return Math.ceil(text.length / 4);
}

// Summarize long agent responses to keep context manageable
function summarizeResponse(message: string, maxLength: number = 300): string {
  if (message.length <= maxLength) return message;
  
  // Extract key points from the first few sentences
  const sentences = message.split(/[.!?]\s+/).filter(s => s.length > 20);
  let summary = '';
  
  for (const sentence of sentences) {
    if ((summary + sentence).length > maxLength - 20) break;
    summary += sentence + '. ';
  }
  
  return summary.trim() || message.substring(0, maxLength) + '...';
}

export async function registerRoutes(app: Express): Promise<Server> {
  // Agent discussion endpoint
  app.post('/api/agents/discuss', async (req, res) => {
    try {
      const { transcript, agentRole, context } = req.body;

      if (!transcript || !agentRole) {
        return res.status(400).json({ 
          error: 'Missing required fields: transcript and agentRole' 
        });
      }

      // Validate agentRole
      if (!AGENT_PROMPTS[agentRole as keyof typeof AGENT_PROMPTS]) {
        return res.status(400).json({ 
          error: `Invalid agentRole. Must be one of: ${Object.keys(AGENT_PROMPTS).join(', ')}` 
        });
      }

      // Build context-aware prompt with summarization
      let prompt = `User request: "${transcript}"\n\n`;
      
      // Add SUMMARIZED context from previous agents to prevent token overflow
      if (context && context.length > 0) {
        prompt += "Previous agent summaries:\n";
        context.forEach((item: any) => {
          const summary = summarizeResponse(item.message, 250);
          prompt += `- ${item.role}: ${summary}\n`;
        });
        prompt += "\n";
      }

      // Combine system prompt and user prompt into one
      const systemPrompt = AGENT_PROMPTS[agentRole as keyof typeof AGENT_PROMPTS];
      const fullPrompt = `${systemPrompt}\n\n${prompt}\n\nAs the ${agentRole} agent, provide your detailed analysis and recommendations.`;

      // Call Gemini AI with token safeguards
      const promptTokens = estimateTokenCount(fullPrompt);
      const maxModelTokens = 1000000; // Gemini 3 Pro Preview: 1M context window!
      const maxOutputTokens = 8192; // Maximum output tokens per response
      const safeOutputTokens = Math.min(maxOutputTokens, Math.max(2000, maxOutputTokens - Math.min(promptTokens, 10000)));
      
      console.log(`[${agentRole}] Full prompt: ${fullPrompt.length} chars (~${promptTokens} tokens)`);
      console.log(`[${agentRole}] Allocating ${safeOutputTokens} tokens for output`);
      console.log(`[${agentRole}] Model: gemini-3-pro-preview (1M context window)`);
      
      // With 1M context, we're unlikely to hit limits, but still warn for extremely large prompts
      if (promptTokens > 100000) {
        console.warn(`[${agentRole}] WARNING: Very large prompt (${promptTokens} tokens). Consider breaking into smaller requests.`);
      }
      
      const response = await ai.models.generateContent({
        model: "gemini-3-pro-preview",
        contents: fullPrompt,
        config: {
          maxOutputTokens: safeOutputTokens,
          temperature: 0.7,
        }
      });

      // Debug: Check for safety blocks or truncation
      console.log(`[${agentRole}] Candidates:`, response.candidates?.length);
      if (response.candidates && response.candidates[0]) {
        const candidate = response.candidates[0];
        console.log(`[${agentRole}] Finish reason:`, candidate.finishReason);
        console.log(`[${agentRole}] Safety ratings:`, candidate.safetyRatings);
        console.log(`[${agentRole}] Content parts:`, candidate.content?.parts?.length);
        
        // Log each part
        candidate.content?.parts?.forEach((part: any, idx: number) => {
          console.log(`[${agentRole}] Part ${idx}:`, part.text?.substring(0, 100));
        });
      }
      
      // Extract text
      const message = response.text || "I apologize, but I couldn't generate a response.";
      console.log(`[${agentRole}] Extracted text length: ${message.length} chars`);

      // Check if response was truncated
      const finishReason = response.candidates?.[0]?.finishReason;
      const wasTruncated = finishReason === 'MAX_TOKENS';
      
      // Include warning if truncated or prompt is extremely large
      let warning: string | undefined;
      if (wasTruncated) {
        warning = `The ${agentRole} agent's response was truncated due to output length limits. The analysis may be incomplete. Consider simplifying your request.`;
        console.warn(`[${agentRole}] TRUNCATED: finishReason=${finishReason}`);
      } else if (promptTokens > 100000) {
        warning = `Your request is extremely complex (${Math.floor(promptTokens / 1000)}K tokens). With Gemini 3 Pro's 1M context window, this should work, but consider breaking into smaller requests if issues occur.`;
      }

      res.json({ 
        message: message.trim(),
        warning,
        truncated: wasTruncated,
        tokenInfo: {
          promptTokens,
          allocatedOutputTokens: safeOutputTokens,
          finishReason
        }
      });
    } catch (error: any) {
      console.error('Gemini API error:', error);
      res.status(500).json({ 
        error: 'Failed to generate agent response',
        details: error.message 
      });
    }
  });

  // Health check endpoint
  app.get('/api/health', (req, res) => {
    res.json({ 
      status: 'ok', 
      geminiConfigured: !!(process.env.AI_INTEGRATIONS_GEMINI_API_KEY && process.env.AI_INTEGRATIONS_GEMINI_BASE_URL)
    });
  });

  const httpServer = createServer(app);

  return httpServer;
}
