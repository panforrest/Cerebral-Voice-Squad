import { Mic, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useState } from "react";

interface VoiceInputProps {
  onTranscript: (text: string) => void;
  isProcessing?: boolean;
}

export default function VoiceInput({ onTranscript, isProcessing = false }: VoiceInputProps) {
  const [isListening, setIsListening] = useState(false);

  const handleVoiceInput = () => {
    if (isProcessing) return;
    
    if (!isListening) {
      setIsListening(true);
      // Simulate voice recording - in real app, use Web Speech API
      setTimeout(() => {
        setIsListening(false);
        onTranscript("Build a user dashboard with authentication");
      }, 2000);
    } else {
      setIsListening(false);
    }
  };

  return (
    <div className="flex flex-col items-center gap-4" data-testid="voice-input-container">
      <button
        onClick={handleVoiceInput}
        disabled={isProcessing}
        className={`
          relative w-20 h-20 rounded-full flex items-center justify-center
          transition-all duration-300
          ${isListening 
            ? 'bg-destructive text-destructive-foreground shadow-lg shadow-destructive/30 animate-pulse scale-105' 
            : isProcessing
            ? 'bg-muted text-muted-foreground cursor-not-allowed'
            : 'bg-primary text-primary-foreground hover-elevate active-elevate-2 shadow-md'
          }
        `}
        data-testid="button-voice-toggle"
      >
        {isListening ? (
          <Square className="w-8 h-8" />
        ) : (
          <Mic className="w-8 h-8" />
        )}
        
        {isListening && (
          <span className="absolute -inset-1 rounded-full border-4 border-destructive animate-ping opacity-75" />
        )}
      </button>
      
      <p className="text-sm text-muted-foreground" data-testid="text-voice-status">
        {isProcessing ? 'Processing...' : isListening ? 'Listening...' : 'Click to speak'}
      </p>
    </div>
  );
}
