import { Mic, Square, AlertCircle } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";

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
  const fullTranscriptRef = useRef<string>("");
  const isStoppedByUserRef = useRef<boolean>(false);
  const restartCountRef = useRef<number>(0);
  const { toast } = useToast();

  useEffect(() => {
    // Check for secure context (HTTPS or localhost)
    if (!window.isSecureContext) {
      console.log("Not secure context");
      setIsSupported(false);
      setErrorMessage("Voice input requires HTTPS or localhost");
      return;
    }

    // Check for browser support
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    
    if (!SpeechRecognition) {
      console.log("No SpeechRecognition support");
      setIsSupported(false);
      setErrorMessage("Browser not supported");
      return;
    }

    console.log("Speech Recognition supported!");

    // Initialize speech recognition
    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-US';

    recognition.onstart = () => {
      console.log("Recognition started");
      setIsListening(true);
      if (restartCountRef.current === 0) {
        setInterimTranscript("");
        fullTranscriptRef.current = "";
      }
    };

    recognition.onresult = (event: any) => {
      console.log("Recognition result event:", event.results.length);
      
      // Reset restart counter - we got speech!
      restartCountRef.current = 0;
      
      let allText = '';
      
      // Get all final and interim results
      for (let i = 0; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        allText += transcript + ' ';
      }

      const trimmedText = allText.trim();
      console.log("Current transcript:", trimmedText);
      
      // Update display
      setInterimTranscript(trimmedText);
      
      // Store in ref
      fullTranscriptRef.current = trimmedText;
    };

    recognition.onerror = (event: any) => {
      console.log("Recognition error:", event.error);
      
      // Handle 'no-speech' by auto-restarting (Chrome is impatient!)
      if (event.error === 'no-speech') {
        console.log("No speech detected, auto-restarting...");
        
        // Don't restart if user manually stopped
        if (isStoppedByUserRef.current) {
          console.log("User stopped manually, not restarting");
          return;
        }
        
        // Limit restarts to prevent infinite loop
        if (restartCountRef.current < 3) {
          restartCountRef.current++;
          console.log(`Auto-restart attempt ${restartCountRef.current}/3`);
          
          // Restart after a brief delay
          setTimeout(() => {
            if (recognitionRef.current && !isStoppedByUserRef.current) {
              try {
                recognitionRef.current.start();
              } catch (e) {
                console.log("Could not restart:", e);
              }
            }
          }, 500);
          return;
        } else {
          console.log("Max restart attempts reached");
          toast({
            title: "No Speech Detected",
            description: "Please speak clearly into your microphone after clicking the button.",
          });
        }
      }
      
      // Ignore 'aborted' errors
      if (event.error === 'aborted') {
        return;
      }
      
      // For other errors, clean up
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      
      setIsListening(false);
      setInterimTranscript("");
      restartCountRef.current = 0;
      
      // Cleanup media stream on error
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach(track => track.stop());
        mediaStreamRef.current = null;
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
      console.log("Recognition ended");
      console.log("Final transcript:", fullTranscriptRef.current);
      console.log("Stopped by user:", isStoppedByUserRef.current);
      
      // If we're auto-restarting due to no-speech, don't process yet
      if (restartCountRef.current > 0 && !isStoppedByUserRef.current) {
        console.log("Auto-restart in progress, not processing yet");
        return;
      }
      
      // Clear timeout
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      
      setIsListening(false);
      restartCountRef.current = 0;
      
      // Send the accumulated transcript if we have one
      const finalTranscript = fullTranscriptRef.current.trim();
      if (finalTranscript) {
        console.log("Sending transcript to parent:", finalTranscript);
        setInterimTranscript("");
        fullTranscriptRef.current = "";
        
        // Cleanup media stream
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach(track => track.stop());
          mediaStreamRef.current = null;
        }
        
        onTranscript(finalTranscript);
      } else {
        console.log("No transcript to send");
        setInterimTranscript("");
        fullTranscriptRef.current = "";
        
        // Cleanup media stream
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach(track => track.stop());
          mediaStreamRef.current = null;
        }
      }
      
      // Reset the flag
      isStoppedByUserRef.current = false;
    };

    recognitionRef.current = recognition;

    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach(track => track.stop());
      }
    };
  }, [onTranscript, toast]);

  const handleStart = async () => {
    if (isProcessing || !isSupported) return;

    try {
      console.log("Requesting microphone access...");
      // Request microphone permission first
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      console.log("Microphone access granted");
      
      // Reset state
      fullTranscriptRef.current = "";
      isStoppedByUserRef.current = false;
      restartCountRef.current = 0;
      
      // Start speech recognition
      console.log("Starting recognition...");
      recognitionRef.current?.start();
      
      // Auto-stop after 30 seconds max
      timeoutRef.current = setTimeout(() => {
        console.log("30 second timeout - stopping");
        isStoppedByUserRef.current = true;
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
  };

  const handleStop = () => {
    console.log("User stopped recording");
    isStoppedByUserRef.current = true;
    restartCountRef.current = 0;
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    recognitionRef.current?.stop();
  };

  return (
    <div className="flex flex-col items-center gap-4" data-testid="voice-input-container">
      <button
        onClick={isListening ? handleStop : handleStart}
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
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground italic" data-testid="text-interim-transcript">
              "{interimTranscript}"
            </p>
            {isListening && (
              <Button 
                size="sm" 
                variant="outline" 
                onClick={handleStop}
                data-testid="button-done"
              >
                Done Speaking
              </Button>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground" data-testid="text-voice-status">
            {isProcessing ? 'Processing...' : isListening ? 'Listening... Start speaking now!' : 'Click microphone to start'}
          </p>
        )}
      </div>
    </div>
  );
}
