import { useCallback, useEffect, useRef, useState } from "react";
import {
  joinTranscript,
  loadVoiceModel,
  mixToMono,
  recorderMime,
  saveVoiceModel,
  voiceError,
  voiceModel,
  type VoiceModelId,
} from "../lib/voice";

export type DictationStatus = "idle" | "starting" | "recording" | "transcribing" | "error";

const SAMPLE_RATE = 16_000;
const MAX_SECONDS = 30;

/** Record the microphone and transcribe it with a local Whisper model. */
export function useDictation({ onText }: { onText: (text: string) => void }) {
  const [status, setStatus] = useState<DictationStatus>("idle");
  const [progress, setProgress] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [model, setModel] = useState<VoiceModelId>(() => loadVoiceModel());
  const worker = useRef<Worker | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const limit = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<Float32Array | null>(null);
  const wanted = useRef<VoiceModelId>(model);
  const deliver = useRef(onText);
  deliver.current = onText;
  const statusRef = useRef(status);
  statusRef.current = status;

  const ensureWorker = useCallback(() => {
    if (worker.current) return worker.current;
    const created = new Worker(new URL("../workers/voice.worker.ts", import.meta.url), {
      type: "module",
    });
    created.onmessage = (event: MessageEvent) => {
      const data = event.data as {
        type: string;
        percent?: number;
        text?: string;
        message?: string;
      };
      if (data.type === "progress") {
        setStatus("starting");
        setProgress(data.percent ?? 0);
        setNote(`Downloading local voice model ${data.percent ?? 0}%`);
      } else if (data.type === "ready") {
        setProgress(null);
        const audio = pending.current;
        if (audio) {
          pending.current = null;
          setStatus("transcribing");
          setNote("Transcribing on this computer…");
          // No transfer list: the clone keeps `pending` intact for this message.
          created.postMessage({ type: "transcribe", audio });
        } else if (statusRef.current !== "recording") {
          setStatus("idle");
          setNote("");
        }
      } else if (data.type === "result") {
        setStatus("idle");
        setNote("");
        setError("");
        deliver.current(data.text ?? "");
      } else if (data.type === "error") {
        pending.current = null;
        setProgress(null);
        setStatus("error");
        setNote("");
        setError(voiceError(data.message ?? ""));
      }
    };
    created.onerror = () => {
      setStatus("error");
      setError("The local voice worker stopped. Restart VibeLobby and try again.");
    };
    worker.current = created;
    return created;
  }, []);

  const stopTracks = useCallback(() => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  }, []);

  useEffect(
    () => () => {
      if (limit.current) clearTimeout(limit.current);
      recorder.current?.state === "recording" && recorder.current.stop();
      stream.current?.getTracks().forEach((track) => track.stop());
      worker.current?.terminate();
      worker.current = null;
    },
    [],
  );

  const toPcm = useCallback(async (blob: Blob) => {
    const data = await blob.arrayBuffer();
    const player = new AudioContext();
    let decoded: AudioBuffer;
    try {
      decoded = await player.decodeAudioData(data);
    } finally {
      await player.close().catch(() => {});
    }
    const channels: Float32Array[] = [];
    for (let c = 0; c < decoded.numberOfChannels; c++) channels.push(decoded.getChannelData(c));
    const mono = mixToMono(channels);
    if (!mono.length) return new Float32Array(0);
    const frames = Math.max(1, Math.ceil(decoded.duration * SAMPLE_RATE));
    const offline = new OfflineAudioContext(1, frames, SAMPLE_RATE);
    const source = offline.createBufferSource();
    const buffer = offline.createBuffer(1, mono.length, decoded.sampleRate);
    buffer.copyToChannel(mono, 0);
    source.buffer = buffer;
    source.connect(offline.destination);
    source.start();
    const rendered = await offline.startRendering();
    return rendered.getChannelData(0).slice();
  }, []);

  const transcribe = useCallback(
    async (blob: Blob) => {
      setStatus("transcribing");
      setNote("Preparing audio…");
      try {
        const pcm = await toPcm(blob);
        if (!pcm.length) {
          setStatus("idle");
          setNote("");
          return;
        }
        const active = ensureWorker();
        pending.current = pcm;
        setNote("Opening local voice model…");
        active.postMessage({ type: "load", repo: voiceModel(wanted.current).repo });
      } catch (e) {
        setStatus("error");
        setNote("");
        setError(voiceError(e instanceof Error ? e.message : String(e)));
      }
    },
    [ensureWorker, toPcm],
  );

  const finish = useCallback(() => {
    if (limit.current) clearTimeout(limit.current);
    limit.current = null;
    recorder.current = null;
    stopTracks();
    const type = chunks.current[0]?.type || "audio/webm";
    const blob = new Blob(chunks.current, { type });
    chunks.current = [];
    if (!blob.size) {
      setStatus("idle");
      setNote("");
      return;
    }
    void transcribe(blob);
  }, [stopTracks, transcribe]);

  const start = useCallback(async () => {
    if (status === "recording" || status === "starting" || status === "transcribing") return;
    setError("");
    setNote("Waiting for the microphone…");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setStatus("error");
      setNote("");
      setError("Voice dictation needs the desktop app and a working microphone.");
      return;
    }
    setStatus("starting");
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      stream.current = media;
      const mime = recorderMime((type) => MediaRecorder.isTypeSupported(type));
      const active = mime ? new MediaRecorder(media, { mimeType: mime }) : new MediaRecorder(media);
      chunks.current = [];
      active.ondataavailable = (event) => {
        if (event.data.size) chunks.current.push(event.data);
      };
      active.onstop = finish;
      active.onerror = () => {
        stopTracks();
        setStatus("error");
        setNote("");
        setError("Recording stopped with an error. Try again.");
      };
      recorder.current = active;
      active.start(250);
      setStatus("recording");
      setNote("Recording… click the mic to stop");
      limit.current = setTimeout(() => {
        if (recorder.current?.state === "recording") recorder.current.stop();
      }, MAX_SECONDS * 1000);
    } catch (e) {
      stopTracks();
      setStatus("error");
      setNote("");
      setError(voiceError(e instanceof Error ? e.message : String(e)));
    }
  }, [finish, status, stopTracks]);

  const stop = useCallback(() => {
    if (recorder.current?.state === "recording") recorder.current.stop();
  }, []);

  /** Change model. The next dictation downloads and uses it. */
  const chooseModel = useCallback((id: VoiceModelId) => {
    setModel(id);
    wanted.current = id;
    saveVoiceModel(id);
    pending.current = null;
    worker.current?.terminate();
    worker.current = null;
    if (status !== "recording") {
      setStatus("idle");
      setNote("");
      setError("");
      setProgress(null);
    }
  }, [status]);

  /** Download the current model now, before the first dictation. */
  const prepare = useCallback(() => {
    setError("");
    const active = ensureWorker();
    setStatus("starting");
    setProgress(0);
    setNote("Downloading local voice model 0%");
    active.postMessage({ type: "load", repo: voiceModel(wanted.current).repo });
  }, [ensureWorker]);

  const resetError = useCallback(() => {
    setError("");
    setStatus("idle");
    setNote("");
  }, []);

  return { status, progress, note, error, model, start, stop, chooseModel, prepare, resetError };
}

export type Dictation = ReturnType<typeof useDictation>;

export { joinTranscript };
