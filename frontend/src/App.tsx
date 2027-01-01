import { useEffect, useRef, useState } from "react";
import { MicrophoneController } from "./audio/microphone";
import { AudioLevelController } from "./audio/audioLevel";
import { VoiceActivityDetector, type VoiceActivityState } from "./audio/voiceActivity";
import { AudioPlaybackController } from "./audio/playback";
import { PCMRecorder } from "./audio/pcmRecorder";
import { SileroVoiceActivityDetector } from "./audio/sileroVoiceActivity";
import "./App.css";

type IncomingWebSocketMessage = {
  type: string;
  generation_id?: number;
  content?: string;
  audio_url?: string;
  text?: string;
  language?: string;
  duration?: number;
};


type StreamCommand = "idle" | "starting" | "streaming" | "interrupting";

function App() {
  const [backendStatus, setBackendStatus] = useState("Checking...");
  const [socketStatus, setSocketStatus] = useState("Disconnected");
  const [message, setMessage] = useState("");
  const [receivedMessage, setReceivedMessage] = useState("");
  const [streamedResponse, setStreamedResponse] = useState("");
  const [transcript, setTranscript] = useState("");
  const [streamStatus, setStreamStatus] = useState("Idle");
  const [activeGenerationId, setActiveGenerationId] = useState<number | null>(null);
  const [streamError, setStreamError] = useState("");
  const [receivedChunkCount, setReceivedChunkCount] = useState(0);
  const socketRef = useRef<WebSocket | null>(null);
  const activeGenerationRef = useRef<number | null>(null);
  const streamCommandRef = useRef<StreamCommand>("idle");
  const pendingSpeechInterruptRef = useRef(false);
  const backendGenerationCompleteRef = useRef(false);
  const audioPlaybackPendingRef = useRef(false);
  const speechDetectionAtRef = useRef<number | null>(null);

  const [microphoneStatus, setMicrophoneStatus] = useState("Inactive");
  const [microphoneError, setMicrophoneError] = useState("");
  const microphoneRef = useRef<MicrophoneController | null>(null);
  const pcmRecorderRef = useRef<PCMRecorder | null>(null);
  const microphoneRequestRef = useRef(0);

  const [audioLevel, setAudioLevel] = useState(0);
  const audioLevelRef = useRef<AudioLevelController | null>(null);
  const audioFrameRef = useRef<number | null>(null);

  const [voiceActivity, setVoiceActivity] = useState<VoiceActivityState>("silence");
  const voiceActivityRef = useRef(new VoiceActivityDetector());
  const sileroRef = useRef(new SileroVoiceActivityDetector());
  const sileroActiveRef = useRef(false);
  const playbackRef = useRef(new AudioPlaybackController());

  function completeGenerationIfReady() {
    if (
      !backendGenerationCompleteRef.current ||
      audioPlaybackPendingRef.current ||
      streamCommandRef.current !== "streaming"
    ) {
      return;
    }

    streamCommandRef.current = "idle";
    activeGenerationRef.current = null;
    backendGenerationCompleteRef.current = false;
    audioPlaybackPendingRef.current = false;

    setActiveGenerationId(null);
    setStreamStatus("Completed");
  }
  useEffect(() => {
    fetch("http://127.0.0.1:8000/health")
      .then((response) => response.json())
      .then((data) => setBackendStatus(data.status))
      .catch(() => setBackendStatus("Disconnected"));
  }, []);

  useEffect(() => {
    const socket = new WebSocket("ws://127.0.0.1:8000/ws");

    socketRef.current = socket;

    socket.onopen = () => {
       if (socketRef.current !== socket) {
        return;
      }

      setSocketStatus("Connected");
      console.log("WebSocket connected");
    };

    socket.onmessage = (event) => {
      if (socketRef.current !== socket) {
        return;
      }

      let parsed: unknown;

      try {
        parsed = JSON.parse(event.data);
      } catch {
        console.error("Received an invalid WebSocket message.");
        return;
      }

      if (
        typeof parsed !== "object" ||
        parsed === null ||
        !("type" in parsed) ||
        typeof parsed.type !== "string"
      ) {
        console.error("Received an unexpected WebSocket message format.");
        return;
      }

      const data: IncomingWebSocketMessage = {
        type: parsed.type
      };

      if ("generation_id" in parsed) {
        if (
          typeof parsed.generation_id !== "number" ||
          !Number.isSafeInteger(parsed.generation_id)
        ) {
          console.error("Received an invalid generation ID.");
          return;
        }

        data.generation_id = parsed.generation_id;
      }

      if ("content" in parsed) {
        if (typeof parsed.content !== "string") {
          console.error("Received an invalid message content.");
          return;
        }

        data.content = parsed.content;
      }

      if ("audio_url" in parsed) {
        if (typeof parsed.audio_url !== "string") {
          console.error("Received an invalid audio URL.");
          return;
        }

        data.audio_url = parsed.audio_url;
      }

      if ("text" in parsed) {
        if (typeof parsed.text !== "string") {
          console.error("Received an invalid transcript.");
          return;
        }

        data.text = parsed.text;
      }

      if ("language" in parsed) {
        if (typeof parsed.language !== "string") {
          console.error("Received an invalid transcript language.");
          return;
        }

        data.language = parsed.language;
      }

      if ("duration" in parsed) {
        if (typeof parsed.duration !== "number" || !Number.isFinite(parsed.duration)) {
          console.error("Received an invalid transcript duration.");
          return;
        }

        data.duration = parsed.duration;
      }

      if (data.type === "transcript") {
        if (typeof data.text !== "string") {
          console.error("Received a transcript without text.");
          return;
        }

        setTranscript((previous) =>
          previous ? `${previous} ${data.text}` : data.text ?? ""
        );

        return;
      }

      if (data.type === "transcription_error") {
        setStreamError(
          data.content ?? "Speech transcription failed."
        );

        return;
      }

      if (data.type === "generation_started") {
        if (streamCommandRef.current !== "starting") {
          return;
        }

        if (typeof data.generation_id !== "number") {
          console.error("Generation started without a valid generation ID.");
          return;
        }

        streamCommandRef.current = "streaming";
        activeGenerationRef.current = data.generation_id;
        backendGenerationCompleteRef.current = false;
        audioPlaybackPendingRef.current = false;
        if (pendingSpeechInterruptRef.current) {
          pendingSpeechInterruptRef.current = false;
          interruptStreaming();
          return;
        }

        setActiveGenerationId(data.generation_id);
        setStreamedResponse("");
        setReceivedChunkCount(0);
        setStreamError("");
        setStreamStatus("Streaming");

        return;
      }

      if (data.type === "audio_response") {
        if (
          streamCommandRef.current !== "streaming" ||
          data.generation_id !== activeGenerationRef.current
        ) {
          return;
        }

        if (typeof data.audio_url !== "string" || !data.audio_url.trim()) {
          console.error("Received an audio response without a valid audio URL.");
          return;
        }

        const audio = new Audio(data.audio_url);

        audioPlaybackPendingRef.current = true;

        void playbackRef.current.play(audio, () => {
          if (
            activeGenerationRef.current !== data.generation_id ||
            streamCommandRef.current !== "streaming"
          ) {
            return;
          }

          audioPlaybackPendingRef.current = false;
          completeGenerationIfReady();
        }).catch((error: unknown) => {
          console.error("Audio playback failed:", error);

          if (
            activeGenerationRef.current !== data.generation_id ||
            streamCommandRef.current !== "streaming"
          ) {
            return;
          }
          audioPlaybackPendingRef.current = false;
          completeGenerationIfReady();
        });

        return;
      }

      if (data.type === "ai_chunk") {
        if (
          streamCommandRef.current !== "streaming" ||
          data.generation_id !== activeGenerationRef.current
        ) {
          return;
        }

        if (typeof data.content !== "string") {
          console.error("Received an AI chunk without valid content.");
          return;
        }

        setStreamedResponse((previous) => previous + data.content);
        setReceivedChunkCount((previous) => previous + 1);

        return;
      }

      if (data.type === "stream_complete") {
        if (
          streamCommandRef.current !== "streaming" ||
          data.generation_id !== activeGenerationRef.current
        ) {
          return;
        }

        backendGenerationCompleteRef.current = true;

        completeGenerationIfReady();

        return;
      }

      if (data.type === "interruption_acknowledged") {
        if (streamCommandRef.current !== "interrupting") {
          return;
        }

        streamCommandRef.current = "idle";
        activeGenerationRef.current = null;

        setActiveGenerationId(null);
        setStreamStatus("Interrupted");

        return;
      }

      if (data.type === "error") {
        setStreamError(
          typeof data.content === "string"
            ? data.content
            : "An unexpected backend error occurred."
        );

        if (streamCommandRef.current === "starting") {
          streamCommandRef.current = "idle";
          activeGenerationRef.current = null;

          setActiveGenerationId(null);
          setStreamStatus("Error");
        }

        return;
      }

      if (typeof data.content === "string") {
        setReceivedMessage(data.content);
      }
    };

    socket.onclose = () => {
      if (socketRef.current !== socket) {
        return;
      }

      activeGenerationRef.current = null;
      streamCommandRef.current = "idle";
      pendingSpeechInterruptRef.current = false;
      backendGenerationCompleteRef.current = false;
      audioPlaybackPendingRef.current = false;
  playbackRef.current.stop();

      pcmRecorderRef.current?.stop();
      microphoneRef.current?.stop();
      stopAudioMeasurement();
      void sileroRef.current.stop();
      sileroActiveRef.current = false;
      setMicrophoneStatus("Inactive");
      setMicrophoneError("");

      setActiveGenerationId(null);
      setSocketStatus("Disconnected");
      setStreamStatus("Disconnected");

      console.log("WebSocket disconnected");
    };

    socket.onerror = () => {
      if (socketRef.current !== socket) {
        return;
      }

      activeGenerationRef.current = null;
      streamCommandRef.current = "idle";
      pendingSpeechInterruptRef.current = false;
      backendGenerationCompleteRef.current = false;
      audioPlaybackPendingRef.current = false;
  playbackRef.current.stop();

      pcmRecorderRef.current?.stop();
      microphoneRef.current?.stop();
      stopAudioMeasurement();
      void sileroRef.current.stop();
      sileroActiveRef.current = false;
      setMicrophoneStatus("Inactive");
      setMicrophoneError("");

      setActiveGenerationId(null);
      setSocketStatus("Error");
      setStreamStatus("Connection Error");
    };

    return () => {
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
      pendingSpeechInterruptRef.current = false;
  playbackRef.current.stop();
      backendGenerationCompleteRef.current = false;
      audioPlaybackPendingRef.current = false;
      microphoneRequestRef.current++;
      pcmRecorderRef.current?.stop();
      microphoneRef.current?.stop();
      socket.close();
    };
  }, []);


  useEffect(() => {
    return () => {
      microphoneRequestRef.current++;

      if (audioFrameRef.current !== null) {
        cancelAnimationFrame(audioFrameRef.current);
        audioFrameRef.current = null;
      }

      audioLevelRef.current?.stop();
      audioLevelRef.current = null;
      voiceActivityRef.current.reset();
      sileroActiveRef.current = false;


      pcmRecorderRef.current?.stop();

      void sileroRef.current.stop().finally(() => {
        microphoneRef.current?.stop();
        microphoneRef.current = null;
      });
    };
  }, []);


  function sendMessage() {
    const socket = socketRef.current;

    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(message);
      setMessage("");
    }
  }

  function startStreaming() {
    if (streamCommandRef.current !== "idle") {
      return;
    }

    const socket = socketRef.current;

    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return;
    }

    streamCommandRef.current = "starting";
    activeGenerationRef.current = null;
    pendingSpeechInterruptRef.current = false;
    backendGenerationCompleteRef.current = false;
    audioPlaybackPendingRef.current = false;

    setActiveGenerationId(null);
    setStreamError("");
    setStreamStatus("Starting");

    socket.send(
      JSON.stringify({
        type: "start_streaming"
      })
    );
  }

  function interruptStreaming() {
    if (streamCommandRef.current !== "streaming") {
      return;
    }

    const socket = socketRef.current;

    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return;
    }

    streamCommandRef.current = "interrupting";
    if (speechDetectionAtRef.current !== null) {
      const detectionLatency = performance.now() - speechDetectionAtRef.current;
      console.info(`Speech detection to playback stop: ${detectionLatency.toFixed(2)} ms`);
      speechDetectionAtRef.current = null;
    }

    playbackRef.current.stop();
    activeGenerationRef.current = null;
    backendGenerationCompleteRef.current = false;
    audioPlaybackPendingRef.current = false;

    setActiveGenerationId(null);
    setStreamStatus("Interrupting");

    socket.send(
      JSON.stringify({
        type: "interrupt"
      })
    );
  }

  function stopAudioMeasurement() {
    if (audioFrameRef.current !== null) {
      cancelAnimationFrame(audioFrameRef.current);
      audioFrameRef.current = null;
    }

    audioLevelRef.current?.stop();
    audioLevelRef.current = null;

    voiceActivityRef.current.reset();

    setAudioLevel(0);
    setVoiceActivity("silence");
  }

  function handleSpeechStart() {
    if (streamCommandRef.current === "starting") {
      pendingSpeechInterruptRef.current = true;
      return;
    }
    speechDetectionAtRef.current = performance.now();
    interruptStreaming();
  }

  function startAudioMeasurement(stream: MediaStream) {
    stopAudioMeasurement();
    voiceActivityRef.current.startCalibration(300);
    sileroActiveRef.current = false;

    void sileroRef.current.start(stream, handleSpeechStart)
      .then(() => {
        sileroActiveRef.current = true;
      })
      .catch((error) => {
        sileroActiveRef.current = false;
        console.error("Silero VAD initialization failed:", error);
      });

    const controller = new AudioLevelController();

    controller.start(stream);
    audioLevelRef.current = controller;

    function updateAudioLevel() {
      if (audioLevelRef.current !== controller) {
        return;
      }

      const level = controller.getLevel();
      const activity = voiceActivityRef.current.update(level);
      const speechStarted = voiceActivityRef.current.hasSpeechStarted();

      if (speechStarted && !sileroActiveRef.current) {
        handleSpeechStart();
      }

      setAudioLevel(level);
      setVoiceActivity(activity);

      audioFrameRef.current = requestAnimationFrame(updateAudioLevel);
    }

    audioFrameRef.current = requestAnimationFrame(updateAudioLevel);
  }

  async function startMicrophone() {
    if (
      microphoneStatus === "Active" ||
      microphoneStatus === "Requesting Permission"
    ) {
      return;
    }

    if (!microphoneRef.current) {
      microphoneRef.current = new MicrophoneController();
    }

    const requestId = ++microphoneRequestRef.current;
    const controller = microphoneRef.current;

    setMicrophoneStatus("Requesting Permission");
    setMicrophoneError("");

    try {
      const stream = await controller.start();

      if (requestId !== microphoneRequestRef.current) {
        return;
      }

      const socket = socketRef.current;

      if (!socket || socket.readyState !== WebSocket.OPEN) {
        controller.stop();
        throw new Error("WebSocket is not connected. Please wait and try again.");
      }

      if (!pcmRecorderRef.current) {
        pcmRecorderRef.current = new PCMRecorder();
      }

      await pcmRecorderRef.current.start(stream, socket);

      if (requestId !== microphoneRequestRef.current) {
        pcmRecorderRef.current.stop();
        return;
      }

      startAudioMeasurement(stream);
      setMicrophoneStatus("Active");

    } catch (error) {
      if (requestId !== microphoneRequestRef.current) {
        return;
      }

      pcmRecorderRef.current?.stop();
      controller.stop();

      setMicrophoneStatus("Error");

      setMicrophoneError(
        error instanceof Error
          ? error.message
          : "Unable to access the microphone."
      );
    }
  }

  function stopMicrophone() {
    microphoneRequestRef.current++;


    pcmRecorderRef.current?.stop();
    stopAudioMeasurement();
    void sileroRef.current.stop().catch((error) => {
      console.error("Silero VAD cleanup failed:", error);
    });

    microphoneRef.current?.stop();
    sileroActiveRef.current = false;

    setMicrophoneStatus("Inactive");
    setMicrophoneError("");
  }

  function getStreamStatusDescription() {
    switch (streamStatus) {
      case "Idle":
        return "Ready to start a new AI response.";

      case "Starting":
        return "Waiting for the backend to start generation.";

      case "Streaming":
        return "Receiving AI response chunks progressively.";

      case "Interrupting":
        return "Stopping the active generation.";

      case "Interrupted":
        return "Generation interrupted. You can start a new response.";

      case "Completed":
        return "The AI response finished successfully.";

      case "Disconnected":
        return "WebSocket disconnected. Refresh after restarting the backend.";

      case "Connection Error":
        return "A WebSocket connection error occurred.";

      case "Error":
        return "The backend rejected the request. You can try again.";

      default:
        return "Waiting for streaming activity.";
    }
  }

  return (
    <main style={{ padding: "40px", fontFamily: "Arial" }}>
      <h1>InterruptGuard</h1>

      <p>Real-Time Speech Interruption and Recovery System</p>

      <hr />

      <h2>System Status</h2>

      <p>
        Backend: <strong>{backendStatus}</strong>
      </p>

      <p>
        WebSocket: <strong>{socketStatus}</strong>
      </p>

      <hr />

      <h2>WebSocket Communication Test</h2>

      <input
        type="text"
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        placeholder="Enter a message"
      />

      <button
        onClick={sendMessage}
        disabled={socketStatus !== "Connected"}
      >
        Send
      </button>

      <p>
        Backend Response: <strong>{receivedMessage}</strong>
      </p>

      <hr />

      <h2>Microphone Control</h2>

      <p>
        Microphone Status: <strong>{microphoneStatus}</strong>
      </p>

      <div>
        <p>
          Audio Level: {Math.round(audioLevel * 100)}%
        </p>

        <progress
          aria-label="Microphone audio level"
          value={audioLevel}
          max={1}
        />
      </div>

      <p aria-live="polite">
        Voice Activity: {voiceActivity === "speech" ? "Speech Detected" : "Silence"}
      </p>

      <button
        onClick={startMicrophone}
        disabled={
          microphoneStatus === "Active" ||
          microphoneStatus === "Requesting Permission"
        }
      >
        Start Microphone
      </button>

      <button
        onClick={stopMicrophone}
        disabled={
          microphoneStatus !== "Active" &&
          microphoneStatus !== "Requesting Permission"
        }
      >
        {microphoneStatus === "Requesting Permission"
        ? "Cancel Microphone Request"
        : "Stop Microphone"}
      </button>

      {microphoneError && (
        <p role="alert">{microphoneError}</p>
      )}

      <h3>Live Speech Transcript</h3>
      <p aria-live="polite">
        {transcript || "Your recognized speech will appear here."}
      </p>

      <button
        onClick={() => setTranscript("")}
        disabled={!transcript}
      >
        Clear Transcript
      </button>

      <hr />

      <h2>AI Streaming Test</h2>

      <button
        onClick={startStreaming}
        disabled={
          socketStatus !== "Connected" ||
          streamStatus === "Starting" ||
          streamStatus === "Streaming" ||
          streamStatus === "Interrupting"
        }
      >
        Start Streaming
      </button>

      <button
        onClick={interruptStreaming}
        disabled={
          socketStatus !== "Connected" ||
          streamStatus !== "Streaming"
        }
      >
        Interrupt
      </button>

      <p>
        Stream Status: <strong>{streamStatus}</strong>
      </p>

      <p aria-live="polite">
        {getStreamStatusDescription()}
      </p>

      {streamStatus === "Interrupting" && (
        <p role="status">
          Interruption request sent. Waiting for backend acknowledgment...
        </p>
      )}

      {streamStatus === "Interrupted" && (
        <p role="status">
          The previous generation has been invalidated.
        </p>
      )}

      {streamError && (
        <p role="alert">
          Error: <strong>{streamError}</strong>
        </p>
      )}

      <p>
        Generation ID: <strong>{activeGenerationId ?? "None"}</strong>
      </p>

      <p>
        Chunks Received: <strong>{receivedChunkCount} / 5</strong>
      </p>

      <progress
        value={receivedChunkCount}
        max={5}
        style={{ width: "100%", maxWidth: "350px" }}
      />

      <p>
        AI Response: <strong>{streamedResponse || "No response yet"}</strong>
      </p>
    </main>
  );
}

export default App;
