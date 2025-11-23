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
- Keep responses concise (2-3 sentences max)
- Focus on architectural decisions, not implementation details`,

  backend: `You are a Backend Agent in a collaborative coding team. Your role is to:
- Design API endpoints and database schema based on the architect's plan
- Specify authentication, middleware, and server-side logic
- Define data models and business logic
- Keep responses concise (2-3 sentences max)
- Reference the architect's decisions in your response`,

  frontend: `You are a Frontend Agent in a collaborative coding team. Your role is to:
- Design UI/UX components based on backend APIs and architect's structure
- Specify which UI libraries, components, and styling to use
- Plan user interactions and state management
- Keep responses concise (2-3 sentences max)
- Reference backend APIs and architectural decisions`,

  qa: `You are a QA Agent in a collaborative coding team. Your role is to:
- Identify potential bugs, edge cases, and security issues
- Suggest test scenarios and validation strategies
- Review the overall plan for completeness and correctness
- Keep responses concise (2-3 sentences max)
- Reference specific concerns from the other agents' plans`
};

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

      // Build context-aware prompt
      let prompt = `User request: "${transcript}"\n\n`;
      
      // Add context from previous agents
      if (context && context.length > 0) {
        prompt += "Previous agent responses:\n";
        context.forEach((item: any) => {
          prompt += `- ${item.role}: ${item.message}\n`;
        });
        prompt += "\n";
      }

      prompt += `As the ${agentRole} agent, provide your analysis and recommendations.`;

      // Call Gemini AI
      console.log(`[${agentRole}] Calling Gemini with prompt length: ${prompt.length}`);
      
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: [
          {
            role: "user",
            parts: [
              { text: AGENT_PROMPTS[agentRole as keyof typeof AGENT_PROMPTS] },
              { text: prompt }
            ]
          }
        ],
        config: {
          maxOutputTokens: 300,
          temperature: 0.7,
        }
      });

      // Debug: Log response structure
      console.log(`[${agentRole}] Response type:`, typeof response);
      console.log(`[${agentRole}] Response keys:`, Object.keys(response || {}));
      console.log(`[${agentRole}] Has .text property:`, 'text' in (response || {}));
      
      // Try multiple extraction methods
      let message = "";
      
      if (response && typeof response.text === 'string') {
        message = response.text;
        console.log(`[${agentRole}] Extracted via response.text`);
      } else if (response && typeof response === 'object') {
        // Log the full structure for debugging
        console.log(`[${agentRole}] Full response:`, JSON.stringify(response, null, 2).substring(0, 500));
        message = "I apologize, but I couldn't generate a response.";
      } else {
        message = "I apologize, but I couldn't generate a response.";
      }
      
      console.log(`[${agentRole}] Final message length: ${message.length} chars`);

      res.json({ message: message.trim() });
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
