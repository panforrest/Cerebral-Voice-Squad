import fetch from 'node-fetch';

const MINIMAX_API_KEY = process.env.MINIMAX_API_KEY;
const MINIMAX_BASE_URL = 'https://api.minimaxi.chat/v1/text_to_speech';

export interface VoiceConfig {
  voiceId?: string;
  emotion?: 'neutral' | 'happy' | 'sad' | 'angry' | 'fearful' | 'disgusted' | 'surprised';
  speed?: number;
}

export interface MinimaxTTSOptions {
  text: string;
  model?: 'speech-02-hd' | 'speech-02-turbo';
  voiceConfig?: VoiceConfig;
}

// Agent-specific voice configurations
export const AGENT_VOICES: Record<string, VoiceConfig> = {
  architect: {
    emotion: 'neutral',
    speed: 0.95, // Slightly slower, more thoughtful
  },
  backend: {
    emotion: 'neutral',
    speed: 1.0, // Normal pace, technical precision
  },
  frontend: {
    emotion: 'happy',
    speed: 1.05, // Slightly faster, more energetic
  },
  qa: {
    emotion: 'neutral',
    speed: 0.98, // Careful, deliberate pace
  },
};

export async function generateSpeech(options: MinimaxTTSOptions): Promise<Buffer | null> {
  if (!MINIMAX_API_KEY) {
    console.warn('[Minimax TTS] API key not configured, skipping TTS generation');
    return null;
  }

  try {
    const { text, model = 'speech-02-turbo', voiceConfig = {} } = options;

    console.log(`[Minimax TTS] Generating speech: ${text.substring(0, 50)}...`);
    console.log(`[Minimax TTS] Model: ${model}, Emotion: ${voiceConfig.emotion || 'auto'}`);

    const requestBody = {
      model,
      text,
      stream: false,
      voice_setting: {
        emotion: voiceConfig.emotion || 'neutral',
        speed: voiceConfig.speed || 1.0,
      },
      audio_setting: {
        format: 'mp3',
        sample_rate: 32000,
        bitrate: 128000,
      },
    };

    // Add voice_id if provided (for voice cloning)
    if (voiceConfig.voiceId) {
      (requestBody as any).voice_id = voiceConfig.voiceId;
    }

    const response = await fetch(MINIMAX_BASE_URL, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${MINIMAX_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`[Minimax TTS] API error (${response.status}):`, errorText);
      return null;
    }

    const data = await response.json() as any;

    // Minimax returns base64 encoded audio in the response
    if (data.audio_file) {
      // If audio_file is a base64 string
      const audioBuffer = Buffer.from(data.audio_file, 'base64');
      console.log(`[Minimax TTS] Generated ${audioBuffer.length} bytes of audio`);
      return audioBuffer;
    } else if (data.data && data.data.audio) {
      // Alternative response format
      const audioBuffer = Buffer.from(data.data.audio, 'base64');
      console.log(`[Minimax TTS] Generated ${audioBuffer.length} bytes of audio`);
      return audioBuffer;
    } else {
      console.error('[Minimax TTS] Unexpected response format:', Object.keys(data));
      return null;
    }
  } catch (error: any) {
    console.error('[Minimax TTS] Error generating speech:', error.message);
    return null;
  }
}

export async function generateAgentSpeech(agentRole: string, text: string): Promise<Buffer | null> {
  const voiceConfig = AGENT_VOICES[agentRole] || AGENT_VOICES.architect;
  
  return generateSpeech({
    text,
    model: 'speech-02-turbo', // Fast model for real-time demo
    voiceConfig,
  });
}
