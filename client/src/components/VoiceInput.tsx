import { Mic, Square, AlertCircle } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { useToast } from "@/hooks/use-toast";

interface VoiceInputProps {
  onTranscript: (text: string) => void;
  isProcessing?: boolean;
}

declare global {
  interface Window {
    SpeechRecognition: any;
    webkitSpeechRecognition: any;
  }
}

export default function VoiceInput({ onTranscript, isProcessing = false }: VoiceInputProps) {
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [isSupported, setIsSupported] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const recognitionRef = useRef<any>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);
  const silenceTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const fullTranscriptRef = useRef<string>("");
  const { toast } = useToast();

  useEffect(() => {
    // Check for secure context (HTTPS or localhost)
    if (!window.isSecureContext) {
      setIsSupported(false);
      setErrorMessage("Voice input requires HTTPS or localhost");
      toast({
        title: "Secure Connection Required",
        description: "Voice recognition requires a secure connection (HTTPS or localhost).",
        variant: "destructive",
      });
      return;
    }

    // Check for browser support
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    
    if (!SpeechRecognition) {
      setIsSupported(false);
      setErrorMessage("Browser not supported");
      toast({
        title: "Not Supported",
        description: "Voice recognition is not supported in your browser. Please use Chrome, Edge, or Safari.",
        variant: "destructive",
      });
      return;
    }

    // Initialize speech recognition
    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-US';
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setIsListening(true);
      setInterimTranscript("");
      fullTranscriptRef.current = "";
    };

    recognition.onresult = (event: any) => {
      let interimText = '';
      let finalText = '';

      // Collect all results
      for (let i = 0; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalText += transcript + ' ';
        } else {
          interimText += transcript;
        }
      }

      // Update accumulated final transcript
      if (finalText) {
        fullTranscriptRef.current += finalText;
      }

      // Show current interim text
      if (interimText) {
        setInterimTranscript(fullTranscriptRef.current + interimText);
      } else if (fullTranscriptRef.current) {
        setInterimTranscript(fullTranscriptRef.current.trim());
      }

      // Clear existing silence timeout
      if (silenceTimeoutRef.current) {
        clearTimeout(silenceTimeoutRef.current);
      }

      // Set new silence timeout - auto-stop after 2 seconds of silence
      silenceTimeoutRef.current = setTimeout(() => {
        if (recognitionRef.current && fullTranscriptRef.current.trim()) {
          recognitionRef.current.stop();
        }
      }, 2000);
    };

    recognition.onerror = (event: any) => {
      // Clear timeouts
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      if (silenceTimeoutRef.current) {
        clearTimeout(silenceTimeoutRef.current);
        silenceTimeoutRef.current = null;
      }
      
      setIsListening(false);
      setInterimTranscript("");
      fullTranscriptRef.current = "";
      
      // Cleanup media stream on error
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach(track => track.stop());
        mediaStreamRef.current = null;
      }
      
      // Ignore 'no-speech' and 'aborted' errors as they're expected
      if (event.error === 'no-speech' || event.error === 'aborted') {
        return;
      }
      
      let errorMessage = "Voice recognition error";
      
      switch (event.error) {
        case 'audio-capture':
          errorMessage = "Microphone not found. Please check your device.";
          break;
        case 'not-allowed':
          errorMessage = "Microphone access denied. Please enable microphone permissions.";
          break;
        case 'network':
          errorMessage = "Network error. Please check your connection.";
          break;
        default:
          errorMessage = `Error: ${event.error}`;
      }

      toast({
        title: "Voice Input Error",
        description: errorMessage,
        variant: "destructive",
      });
    };

    recognition.onend = () => {
      // Clear timeouts
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      if (silenceTimeoutRef.current) {
        clearTimeout(silenceTimeoutRef.current);
        silenceTimeoutRef.current = null;
      }
      
      setIsListening(false);
      
      // Send the accumulated transcript if we have one
      const finalTranscript = fullTranscriptRef.current.trim();
      if (finalTranscript) {
        setInterimTranscript("");
        fullTranscriptRef.current = "";
        
        // Cleanup media stream
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach(track => track.stop());
          mediaStreamRef.current = null;
        }
        
        onTranscript(finalTranscript);
      } else {
        setInterimTranscript("");
        fullTranscriptRef.current = "";
        
        // Cleanup media stream
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach(track => track.stop());
          mediaStreamRef.current = null;
        }
      }
    };

    recognitionRef.current = recognition;

    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
      if (silenceTimeoutRef.current) {
        clearTimeout(silenceTimeoutRef.current);
      }
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach(track => track.stop());
      }
    };
  }, [onTranscript, toast]);

  const handleVoiceInput = async () => {
    if (isProcessing) return;
    
    if (!isSupported) {
      toast({
        title: "Not Supported",
        description: errorMessage || "Voice recognition is not available.",
        variant: "destructive",
      });
      return;
    }

    if (!isListening) {
      try {
        // Request microphone permission first
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        
        // Reset transcript
        fullTranscriptRef.current = "";
        
        // Start speech recognition after permission is granted
        recognitionRef.current?.start();
        
        // Auto-stop after 30 seconds max
        timeoutRef.current = setTimeout(() => {
          if (recognitionRef.current) {
            recognitionRef.current.stop();
          }
        }, 30000);
      } catch (error: any) {
        console.error('Error accessing microphone:', error);
        
        let errorMsg = "Failed to access microphone.";
        if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
          errorMsg = "Microphone permission denied. Please allow microphone access and try again.";
        } else if (error.name === 'NotFoundError') {
          errorMsg = "No microphone found. Please connect a microphone and try again.";
        }
        
        toast({
          title: "Microphone Error",
          description: errorMsg,
          variant: "destructive",
        });
      }
    } else {
      // User manually stopped - send what we have
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      if (silenceTimeoutRef.current) {
        clearTimeout(silenceTimeoutRef.current);
        silenceTimeoutRef.current = null;
      }
      recognitionRef.current?.stop();
    }
  };

  return (
    <div className="flex flex-col items-center gap-4" data-testid="voice-input-container">
      <button
        onClick={handleVoiceInput}
        disabled={isProcessing || !isSupported}
        className={`
          relative w-20 h-20 rounded-full flex items-center justify-center
          transition-all duration-300
          ${isListening 
            ? 'bg-destructive text-destructive-foreground shadow-lg shadow-destructive/30 animate-pulse scale-105' 
            : isProcessing || !isSupported
            ? 'bg-muted text-muted-foreground cursor-not-allowed'
            : 'bg-primary text-primary-foreground hover-elevate active-elevate-2 shadow-md'
          }
        `}
        data-testid="button-voice-toggle"
      >
        {!isSupported ? (
          <AlertCircle className="w-8 h-8" />
        ) : isListening ? (
          <Square className="w-8 h-8" />
        ) : (
          <Mic className="w-8 h-8" />
        )}
        
        {isListening && (
          <span className="absolute -inset-1 rounded-full border-4 border-destructive animate-ping opacity-75" />
        )}
      </button>
      
      <div className="text-center min-h-[3rem] max-w-md px-4">
        {!isSupported ? (
          <p className="text-sm text-destructive" data-testid="text-voice-status">
            {errorMessage}
          </p>
        ) : interimTranscript ? (
          <p className="text-sm text-muted-foreground italic" data-testid="text-interim-transcript">
            "{interimTranscript}"
          </p>
        ) : (
          <p className="text-sm text-muted-foreground" data-testid="text-voice-status">
            {isProcessing ? 'Processing...' : isListening ? 'Speak now... (auto-stops after 2 sec pause)' : 'Click microphone and start speaking'}
          </p>
        )}
      </div>
    </div>
  );
}
