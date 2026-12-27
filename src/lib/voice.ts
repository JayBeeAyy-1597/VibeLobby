// Local voice dictation settings and small pure helpers.
// The model runs in a Web Worker on this computer through Transformers.js.

export type VoiceModelId = "balanced" | "best";

export type VoiceModel = {
  id: VoiceModelId;
  /** Hugging Face ONNX repo, downloaded once and cached on this computer. */
  repo: string;
  label: string;
  /** Download size shown to the user before the first download. */
  size: string;
  note: string;
};

export const VOICE_MODELS: VoiceModel[] = [
  {
    id: "balanced",
    repo: "onnx-community/whisper-base",
    label: "Balanced",
    size: "~80 MB",
    note: "Fast on any computer. Tuned for English dictation.",
  },
  {
    id: "best",
    repo: "onnx-community/whisper-small",
    label: "Best",
    size: "~250 MB",
    note: "Higher accuracy for English. Takes a few seconds per sentence.",
  },
];

export const VOICE_KEY = "vibelobby.voiceModel";

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadVoiceModel(): VoiceModelId {
  const saved = storage()?.getItem(VOICE_KEY);
  return saved === "best" ? "best" : "balanced";
}

export function saveVoiceModel(id: VoiceModelId) {
  try {
    storage()?.setItem(VOICE_KEY, id);
  } catch {
    /* Storage may be disabled. */
  }
}

export function voiceModel(id: VoiceModelId): VoiceModel {
  return VOICE_MODELS.find((model) => model.id === id) ?? VOICE_MODELS[0];
}

/** Add dictated text to the end of a draft without doubling spaces or newlines. */
export function joinTranscript(draft: string, text: string) {
  const addition = text.replace(/\s+/g, " ").trim();
  if (!addition) return draft;
  if (!draft) return addition;
  if (/\s$/.test(draft)) return draft + addition;
  return draft + " " + addition;
}

/** First MediaRecorder type the WebView can record to; empty lets it choose. */
export function recorderMime(supported: (type: string) => boolean) {
  return ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"]
    .find((type) => {
      try {
        return supported(type);
      } catch {
        return false;
      }
    }) ?? "";
}

/** Fold every channel into one mono buffer (keeps the source sample rate). */
export function mixToMono(channels: Float32Array[]) {
  if (!channels.length) return new Float32Array(0);
  const length = channels[0].length;
  const out = new Float32Array(length);
  for (const data of channels) {
    const scale = 1 / channels.length;
    for (let i = 0; i < length; i++) out[i] += data[i] * scale;
  }
  return out;
}

/** Human-friendly error for the common microphone and download failures. */
export function voiceError(raw: string) {
  if (/NotAllowed|Permission|denied/i.test(raw))
    return "Microphone access is blocked. Allow the microphone for VibeLobby and try again.";
  if (/NotFound|Requested device|no device/i.test(raw))
    return "No microphone was found. Plug one in and try again.";
  if (/fetch|network|Failed to download|Could not|load/i.test(raw))
    return "Could not download the voice model. Check your internet connection and try again.";
  return raw || "Voice dictation failed. Try again.";
}
