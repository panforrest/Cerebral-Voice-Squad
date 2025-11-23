import { useState } from "react";
import Header from "@/components/Header";
import VoiceInput from "@/components/VoiceInput";
import AgentCard, { type AgentStatus } from "@/components/AgentCard";
import CodeDisplay from "@/components/CodeDisplay";
import ConversationHistory from "@/components/ConversationHistory";
import ResearchSources from "@/components/ResearchSources";
import { Compass, Database, Palette, Shield, ChevronLeft, ChevronRight, Code2, Download, Lightbulb } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";

interface AgentState {
  status: AgentStatus;
  message: string;
  audioData?: string; // Base64 encoded MP3 audio
}

interface SearchResult {
  title: string;
  url: string;
  description: string;
}

interface ResearchData {
  query: string;
  results: SearchResult[];
  allResults?: SearchResult[];
  totalAvailable?: number;
  summary: string;
}

interface Conversation {
  id: string;
  timestamp: Date;
  command: string;
  status: 'completed' | 'in-progress' | 'failed';
  agentStates?: Record<string, AgentState>;
  researchData?: ResearchData | null;
}

// Global audio control - allows stopping audio playback
let currentAudio: HTMLAudioElement | null = null;
let currentAudioUrl: string | null = null;

// Stop any currently playing audio
function stopCurrentAudio() {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.currentTime = 0;
    currentAudio = null;
  }
  if (currentAudioUrl) {
    URL.revokeObjectURL(currentAudioUrl);
    currentAudioUrl = null;
  }
}

// Play audio from base64 data with robust error handling
function playAudio(base64Audio: string, onStart?: () => void, onEnd?: () => void): Promise<void> {
  return new Promise((resolve) => {
    // Stop any currently playing audio
    stopCurrentAudio();
    
    let url: string | null = null;
    
    try {
      // Convert base64 to blob
      const binaryString = atob(base64Audio);
      const bytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: 'audio/mp3' });
      url = URL.createObjectURL(blob);
      currentAudioUrl = url;
      
      // Create and play audio element
      const audio = new Audio(url);
      currentAudio = audio;
      
      if (onStart) onStart();
      
      const cleanup = () => {
        if (url) {
          URL.revokeObjectURL(url);
          url = null;
        }
        currentAudio = null;
        currentAudioUrl = null;
        if (onEnd) onEnd();
      };
      
      audio.onended = () => {
        cleanup();
        resolve();
      };
      
      audio.onerror = () => {
        console.warn('Audio playback error - continuing without audio');
        cleanup();
        resolve(); // Don't reject - allow flow to continue
      };
      
      // Handle autoplay denials gracefully
      audio.play().catch((error) => {
        console.warn('Audio autoplay denied or failed - continuing without audio:', error.message);
        cleanup();
        resolve(); // Don't reject - allow flow to continue
      });
    } catch (error) {
      console.warn('Audio processing error - continuing without audio:', error);
      if (url) {
        URL.revokeObjectURL(url);
      }
      if (onEnd) onEnd();
      resolve(); // Don't reject - allow flow to continue
    }
  });
}

// Extract code blocks from agent responses
function extractCodeFromResponses(agentStates: Record<string, AgentState>): Array<{ code: string; language: string; filename: string }> {
  const codeBlocks: Array<{ code: string; language: string; filename: string }> = [];
  const allMessages = Object.values(agentStates).map(state => state.message).join('\n\n');
  
  // Match code blocks with language identifier
  const codeBlockRegex = /```(\w+)?\s*\n([\s\S]*?)```/g;
  let match;
  
  while ((match = codeBlockRegex.exec(allMessages)) !== null) {
    const language = match[1] || 'typescript';
    const code = match[2].trim();
    
    // Try to extract filename from preceding text
    const beforeBlock = allMessages.substring(Math.max(0, match.index - 200), match.index);
    const filenameMatch = beforeBlock.match(/(?:file|create|in|as)\s*[:`]?([a-zA-Z0-9_/.-]+\.(tsx?|jsx?|css|json|md))[`]?/i);
    const filename = filenameMatch ? filenameMatch[1] : `code.${language}`;
    
    codeBlocks.push({ code, language, filename });
  }
  
  return codeBlocks;
}

export default function Home() {
  const { toast } = useToast();
  const [transcript, setTranscript] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [showHistory, setShowHistory] = useState(true);
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [showCode, setShowCode] = useState(true);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversation, setActiveConversation] = useState<string | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [researchData, setResearchData] = useState<ResearchData | null>(null);
  const [applyResearchToNext, setApplyResearchToNext] = useState(false);
  
  // Reset toggle when research is cleared (ensures fresh state)
  const handleToggleChange = (enabled: boolean) => {
    setApplyResearchToNext(enabled);
    if (!enabled) {
      console.log('User disabled "Apply Research" toggle');
    }
  };

  // Agent states
  const [agentStates, setAgentStates] = useState<Record<string, AgentState>>({
    architect: { status: 'idle', message: '' },
    backend: { status: 'idle', message: '' },
    frontend: { status: 'idle', message: '' },
    qa: { status: 'idle', message: '' },
  });

  const handleSelectConversation = (conversationId: string) => {
    const conversation = conversations.find(c => c.id === conversationId);
    if (!conversation || !conversation.agentStates) return;
    
    // Load the previous conversation's data
    setActiveConversation(conversationId);
    setTranscript(conversation.command);
    setAgentStates(conversation.agentStates);
    setResearchData(conversation.researchData || null);
    
    toast({
      title: "Conversation Loaded",
      description: "Viewing previous discussion",
    });
  };

  const handleDownloadAllCode = () => {
    const codeBlocks = extractCodeFromResponses(agentStates);
    
    if (codeBlocks.length === 0) {
      toast({
        title: "No Code Found",
        description: "No code blocks were generated in this conversation.",
        variant: "default",
      });
      return;
    }

    // Create a combined text file with all code blocks
    let combinedContent = `# Generated Code - ${new Date().toLocaleString()}\n`;
    combinedContent += `# Command: ${transcript}\n\n`;
    combinedContent += `${'='.repeat(80)}\n\n`;

    codeBlocks.forEach((block, index) => {
      combinedContent += `File: ${block.filename}\n`;
      combinedContent += `Language: ${block.language}\n`;
      combinedContent += `${'-'.repeat(80)}\n\n`;
      combinedContent += block.code;
      combinedContent += `\n\n${'='.repeat(80)}\n\n`;
    });

    // Download as a single file
    const blob = new Blob([combinedContent], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `generated-code-${Date.now()}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    toast({
      title: "Code Downloaded",
      description: `Downloaded ${codeBlocks.length} code block${codeBlocks.length > 1 ? 's' : ''} as a single file.`,
    });
  };

  const handleTranscript = async (text: string) => {
    setTranscript(text);
    setIsProcessing(true);
    
    const context: { role: string; message: string }[] = [];
    
    // Explicit UI toggle approach - no regex guessing!
    // If user clicked "Apply Research" toggle, pass research context to agents
    // This is 100% reliable with zero false positives
    const isFollowUpImplementation = Boolean(applyResearchToNext && researchData !== null);
    let previousResearch: ResearchData | null = isFollowUpImplementation ? researchData : null;
    
    if (isFollowUpImplementation) {
      console.log('✅ User enabled "Apply Research" - passing research context to agents');
    } else if (researchData) {
      console.log('ℹ️ Research exists but "Apply Research" not enabled - starting fresh conversation');
    }

    try {
      // Architect Agent
      setAgentStates(prev => ({
        ...prev,
        architect: { status: 'thinking', message: '' }
      }));

      const architectResponse = await fetch('/api/agents/discuss', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          transcript: text, 
          agentRole: 'architect',
          context,
          demoMode,
          previousResearch // Include research from Step 2 if available
        })
      });
      
      if (!architectResponse.ok) {
        throw new Error(`Architect API error: ${architectResponse.status}`);
      }
      
      const architectData = await architectResponse.json();
      context.push({ role: 'Architect', message: architectData.message });
      
      // Store research data if available
      if (architectData.researchData) {
        setResearchData(architectData.researchData);
        toast({
          title: "🔍 Research Completed",
          description: `Found ${architectData.researchData.results.length} relevant sources via Brave Search`,
          duration: 4000,
        });
      }
      
      // Show warning if prompt was too large or truncated (unless in Demo Mode)
      if (architectData.warning && !demoMode) {
        toast({
          title: architectData.truncated ? "⚠️ Response Truncated" : "⚠️ Complex Request",
          description: architectData.warning,
          variant: "destructive",
          duration: 8000,
        });
      }
      
      // Update architect UI (non-blocking) and START backend/frontend immediately
      setAgentStates(prev => ({
        ...prev,
        architect: { 
          status: 'speaking', 
          message: architectData.message || "Error generating response",
          audioData: architectData.audioData
        },
        backend: { status: 'thinking', message: '' },
        frontend: { status: 'thinking', message: '' }
      }));

      // Play architect audio if available (await to prevent overlap)
      if (architectData.audioData) {
        await playAudio(
          architectData.audioData,
          () => setIsAudioPlaying(true),
          () => setIsAudioPlaying(false)
        );
      }

      // Mark architect complete after audio playback
      setAgentStates(prev => ({
        ...prev,
        architect: { ...prev.architect, status: 'complete' }
      }));

      // Backend and Frontend Agents (PARALLEL EXECUTION - started immediately!)
      const [backendResponse, frontendResponse] = await Promise.all([
        fetch('/api/agents/discuss', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            transcript: text, 
            agentRole: 'backend',
            context,
            demoMode,
            previousResearch // Include research context if available
          })
        }),
        fetch('/api/agents/discuss', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            transcript: text, 
            agentRole: 'frontend',
            context,
            demoMode,
            previousResearch // Include research context if available
          })
        })
      ]);
      
      if (!backendResponse.ok) {
        throw new Error(`Backend API error: ${backendResponse.status}`);
      }
      if (!frontendResponse.ok) {
        throw new Error(`Frontend API error: ${frontendResponse.status}`);
      }
      
      const [backendData, frontendData] = await Promise.all([
        backendResponse.json(),
        frontendResponse.json()
      ]);
      
      context.push({ role: 'Backend', message: backendData.message });
      context.push({ role: 'Frontend', message: frontendData.message });
      
      // Show warnings if prompt was too large or truncated (unless in Demo Mode)
      if (backendData.warning && !demoMode) {
        toast({
          title: backendData.truncated ? "⚠️ Response Truncated" : "⚠️ Complex Request",
          description: backendData.warning,
          variant: "destructive",
          duration: 8000,
        });
      }
      if (frontendData.warning && !demoMode) {
        toast({
          title: frontendData.truncated ? "⚠️ Response Truncated" : "⚠️ Complex Request",
          description: frontendData.warning,
          variant: "destructive",
          duration: 8000,
        });
      }
      
      // Update backend/frontend UI (non-blocking) and START QA immediately
      setAgentStates(prev => ({
        ...prev,
        backend: { 
          status: 'speaking', 
          message: backendData.message || "Error generating response",
          audioData: backendData.audioData
        },
        frontend: { 
          status: 'speaking', 
          message: frontendData.message || "Error generating response",
          audioData: frontendData.audioData
        },
        qa: { status: 'thinking', message: '' }
      }));

      // Play backend audio and mark complete
      if (backendData.audioData) {
        await playAudio(
          backendData.audioData,
          () => setIsAudioPlaying(true),
          () => setIsAudioPlaying(false)
        );
      }
      setAgentStates(prev => ({
        ...prev,
        backend: { ...prev.backend, status: 'complete' }
      }));

      // Play frontend audio and mark complete
      if (frontendData.audioData) {
        await playAudio(
          frontendData.audioData,
          () => setIsAudioPlaying(true),
          () => setIsAudioPlaying(false)
        );
      }
      setAgentStates(prev => ({
        ...prev,
        frontend: { ...prev.frontend, status: 'complete' }
      }));

      // QA Agent
      const qaResponse = await fetch('/api/agents/discuss', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          transcript: text, 
          agentRole: 'qa',
          context,
          demoMode,
          previousResearch // Include research context if available
        })
      });
      
      if (!qaResponse.ok) {
        throw new Error(`QA API error: ${qaResponse.status}`);
      }
      
      const qaData = await qaResponse.json();
      
      // Show warning if prompt was too large or truncated (unless in Demo Mode)
      if (qaData.warning && !demoMode) {
        toast({
          title: qaData.truncated ? "⚠️ Response Truncated" : "⚠️ Complex Request",
          description: qaData.warning,
          variant: "destructive",
          duration: 8000,
        });
      }
      
      setAgentStates(prev => ({
        ...prev,
        qa: { 
          status: 'speaking', 
          message: qaData.message || "Error generating response",
          audioData: qaData.audioData
        }
      }));

      // Play QA audio if available and mark complete
      if (qaData.audioData) {
        await playAudio(
          qaData.audioData,
          () => setIsAudioPlaying(true),
          () => setIsAudioPlaying(false)
        );
      }
      setAgentStates(prev => ({
        ...prev,
        qa: { ...prev.qa, status: 'complete' }
      }));

      // Save conversation to history with agent states (use actual response data, not React state)
      const newConversation: Conversation = {
        id: Date.now().toString(),
        timestamp: new Date(),
        command: text,
        status: 'completed',
        agentStates: {
          architect: { 
            status: 'complete', 
            message: architectData.message || "Error generating response",
            audioData: architectData.audioData
          },
          backend: { 
            status: 'complete', 
            message: backendData.message || "Error generating response",
            audioData: backendData.audioData
          },
          frontend: { 
            status: 'complete', 
            message: frontendData.message || "Error generating response",
            audioData: frontendData.audioData
          },
          qa: { 
            status: 'complete', 
            message: qaData.message || "Error generating response",
            audioData: qaData.audioData
          }
        },
        researchData: architectData.researchData || null
      };
      setConversations(prev => [newConversation, ...prev]);
      setActiveConversation(newConversation.id);
      
      // Clear research data and toggle after follow-up implementation (Step 3) completes
      // This prevents stale research from contaminating future unrelated requests
      if (isFollowUpImplementation) {
        console.log('Clearing research data and toggle after follow-up implementation');
        setResearchData(null);
        setApplyResearchToNext(false);
      }
      
      // If user made a fresh request while toggle was on (didn't use research), clear toggle
      if (!isFollowUpImplementation && applyResearchToNext) {
        console.log('Clearing "Apply Research" toggle - user started new conversation without using research');
        setApplyResearchToNext(false);
      }

    } catch (error) {
      console.error('Error during agent discussion:', error);
      
      // Save failed conversation
      const failedConversation: Conversation = {
        id: Date.now().toString(),
        timestamp: new Date(),
        command: text,
        status: 'failed'
      };
      setConversations(prev => [failedConversation, ...prev]);
      
      setAgentStates({
        architect: { status: 'idle', message: '' },
        backend: { status: 'idle', message: '' },
        frontend: { status: 'idle', message: '' },
        qa: { status: 'idle', message: 'Error: Failed to connect to AI agents. Please try again.' },
      });
      
      // Clear toggle on error to prevent stale research on retry
      if (applyResearchToNext) {
        console.log('Clearing "Apply Research" toggle due to error');
        setApplyResearchToNext(false);
      }
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="flex flex-col h-screen">
      <Header 
        demoMode={demoMode}
        onDemoModeToggle={(enabled) => {
          setDemoMode(enabled);
          toast({
            title: enabled ? "🎬 Demo Mode Enabled" : "✨ Production Mode Enabled",
            description: enabled 
              ? "Using Gemini 2.5 Flash for faster responses (~10-15s per agent)" 
              : "Using Gemini 3 Pro for highest quality responses (~30-60s per agent)",
          });
        }}
        onNewConversation={() => {
          console.log('New conversation');
          setTranscript("");
          setResearchData(null);
          setAgentStates({
            architect: { status: 'idle', message: '' },
            backend: { status: 'idle', message: '' },
            frontend: { status: 'idle', message: '' },
            qa: { status: 'idle', message: '' },
          });
        }}
        onSettings={() => console.log('Settings')}
      />
      
      <div className="flex flex-1 overflow-hidden">
        {/* History Sidebar */}
        <div className={`border-r transition-all duration-300 ${showHistory ? 'w-64' : 'w-0'} overflow-hidden`}>
          <div className="h-full flex flex-col">
            <div className="p-4 border-b">
              <h2 className="font-semibold">History</h2>
            </div>
            <ScrollArea className="flex-1 p-4">
              <ConversationHistory 
                conversations={conversations}
                activeId={activeConversation || ''}
                onSelectConversation={handleSelectConversation}
              />
            </ScrollArea>
          </div>
        </div>

        {/* Toggle History Button */}
        {!showHistory && (
          <Button
            variant="ghost"
            size="icon"
            className="absolute left-0 top-20 z-10"
            onClick={() => setShowHistory(true)}
            data-testid="button-show-history"
          >
            <ChevronRight className="w-4 h-4" />
          </Button>
        )}

        {showHistory && (
          <Button
            variant="ghost"
            size="icon"
            className="absolute left-64 top-20 z-10 -ml-10"
            onClick={() => setShowHistory(false)}
            data-testid="button-hide-history"
          >
            <ChevronLeft className="w-4 h-4" />
          </Button>
        )}

        {/* Main Content */}
        <div className="flex-1 overflow-hidden">
          <ScrollArea className="h-full">
            <div className="max-w-4xl mx-auto p-6 space-y-8">
              {/* Voice Input */}
              {!transcript && (
                <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-6">
                  <div className="text-center space-y-2">
                    <h2 className="text-4xl font-bold">Start with Your Voice</h2>
                    <p className="text-muted-foreground">Speak your coding request and let our AI agents collaborate</p>
                  </div>
                  <div className="flex flex-col items-center gap-3">
                    <VoiceInput 
                      onTranscript={handleTranscript}
                      isProcessing={isProcessing}
                    />
                    {isAudioPlaying && (
                      <Button
                        variant="destructive"
                        size="lg"
                        onClick={() => {
                          stopCurrentAudio();
                          setIsAudioPlaying(false);
                        }}
                        data-testid="button-stop-audio"
                        className="animate-pulse"
                      >
                        Stop Speaking
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {/* User Transcript */}
              {transcript && (
                <div className="space-y-2">
                  <p className="text-sm text-muted-foreground">Your Request:</p>
                  <div className="rounded-lg bg-muted p-4">
                    <p className="text-lg" data-testid="text-user-transcript">{transcript}</p>
                  </div>
                </div>
              )}

              {/* Research Sources */}
              {researchData && (
                <div className="space-y-3">
                  <ResearchSources data={researchData} />
                  
                  {/* Apply Research Toggle */}
                  <Card className="border-primary/50 bg-primary/5" data-testid="card-apply-research-toggle">
                    <CardContent className="py-3 px-4">
                      <div className="flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                          <Lightbulb className="w-5 h-5 text-primary" />
                          <div className="flex-1">
                            <Label 
                              htmlFor="apply-research-toggle" 
                              className="text-sm font-medium cursor-pointer"
                            >
                              Apply research to next request
                            </Label>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              Enable to implement based on the research findings above
                            </p>
                          </div>
                        </div>
                        <Switch
                          id="apply-research-toggle"
                          checked={applyResearchToNext}
                          onCheckedChange={handleToggleChange}
                          data-testid="switch-apply-research"
                        />
                      </div>
                    </CardContent>
                  </Card>
                </div>
              )}

              {/* Agent Cards */}
              {transcript && (
                <div className="space-y-4">
                  <h3 className="text-2xl font-semibold">Agent Discussion</h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <AgentCard
                      agentType="architect"
                      name="Architect Agent"
                      role="System Design & Architecture"
                      icon={Compass}
                      message={agentStates.architect.message}
                      status={agentStates.architect.status}
                      audioUrl={agentStates.architect.message ? "https://example.com/audio" : undefined}
                    />
                    
                    <AgentCard
                      agentType="backend"
                      name="Backend Agent"
                      role="API & Database Design"
                      icon={Database}
                      message={agentStates.backend.message}
                      status={agentStates.backend.status}
                      audioUrl={agentStates.backend.message ? "https://example.com/audio" : undefined}
                    />
                    
                    <AgentCard
                      agentType="frontend"
                      name="Frontend Agent"
                      role="UI/UX Implementation"
                      icon={Palette}
                      message={agentStates.frontend.message}
                      status={agentStates.frontend.status}
                      audioUrl={agentStates.frontend.message ? "https://example.com/audio" : undefined}
                    />
                    
                    <AgentCard
                      agentType="qa"
                      name="QA Agent"
                      role="Testing & Quality Assurance"
                      icon={Shield}
                      message={agentStates.qa.message}
                      status={agentStates.qa.status}
                      audioUrl={agentStates.qa.message ? "https://example.com/audio" : undefined}
                    />
                  </div>
                </div>
              )}

              {/* Generated Code */}
              {transcript && agentStates.qa.status === 'complete' && (() => {
                const codeBlocks = extractCodeFromResponses(agentStates);
                return codeBlocks.length > 0 && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-2xl font-semibold flex items-center gap-2">
                        <Code2 className="w-6 h-6" />
                        Generated Code
                      </h3>
                      <Button 
                        onClick={handleDownloadAllCode}
                        variant="default"
                        size="sm"
                        className="gap-2"
                        data-testid="button-download-all-main"
                      >
                        <Download className="w-4 h-4" />
                        Download All ({codeBlocks.length} file{codeBlocks.length > 1 ? 's' : ''})
                      </Button>
                    </div>
                    {codeBlocks.map((block, index) => (
                      <CodeDisplay 
                        key={index}
                        code={block.code}
                        language={block.language}
                        filename={block.filename}
                      />
                    ))}
                  </div>
                );
              })()}

              {/* Follow-up Voice Input */}
              {transcript && agentStates.qa.status === 'complete' && (
                <div className="space-y-4 pt-8 border-t">
                  <div className="text-center space-y-2">
                    <h3 className="text-2xl font-semibold">Ask a Follow-Up Question</h3>
                    <p className="text-muted-foreground">
                      Want to research best practices or request modifications? Use your voice to continue.
                    </p>
                  </div>
                  <div className="flex flex-col items-center gap-3">
                    <VoiceInput 
                      onTranscript={handleTranscript}
                      isProcessing={isProcessing}
                    />
                    {isAudioPlaying && (
                      <Button
                        variant="destructive"
                        size="lg"
                        onClick={() => {
                          stopCurrentAudio();
                          setIsAudioPlaying(false);
                        }}
                        data-testid="button-stop-audio-followup"
                        className="animate-pulse"
                      >
                        Stop Speaking
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </ScrollArea>
        </div>

        {/* Code Preview Sidebar */}
        <div className={`border-l transition-all duration-300 ${showCode && transcript ? 'w-96' : 'w-0'} overflow-hidden`}>
          <div className="h-full flex flex-col">
            <div className="p-4 border-b flex items-center justify-between gap-2">
              <h2 className="font-semibold">Code Preview</h2>
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadAllCode}
                  data-testid="button-download-code"
                  className="gap-2"
                >
                  <Download className="w-4 h-4" />
                  Download All
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowCode(false)}
                  data-testid="button-hide-code"
                  title="Hide code preview"
                >
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
            <ScrollArea className="flex-1 p-4">
              {agentStates.qa.status === 'complete' && (() => {
                const codeBlocks = extractCodeFromResponses(agentStates);
                return codeBlocks.map((block, index) => (
                  <div key={index} className="mb-4 last:mb-0">
                    <CodeDisplay 
                      code={block.code}
                      language={block.language}
                      filename={block.filename}
                    />
                  </div>
                ));
              })()}
            </ScrollArea>
          </div>
        </div>

        {/* Toggle Code Button */}
        {!showCode && transcript && (
          <Button
            variant="ghost"
            size="icon"
            className="absolute right-0 top-20 z-10"
            onClick={() => setShowCode(true)}
            data-testid="button-show-code"
          >
            <ChevronLeft className="w-4 h-4" />
          </Button>
        )}
      </div>
    </div>
  );
}
