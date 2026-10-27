import { useEffect, useRef, useState } from "react";
import { MicrophoneController } from "./audio/microphone";
import "./App.css";

type IncomingWebSocketMessage = {
  type: string;
  generation_id?: number;
  content?: string;
};


type StreamCommand = "idle" | "starting" | "streaming" | "interrupting";

function App() {
  const [backendStatus, setBackendStatus] = useState("Checking...");
  const [socketStatus, setSocketStatus] = useState("Disconnected");
  const [message, setMessage] = useState("");
  const [receivedMessage, setReceivedMessage] = useState("");
  const [streamedResponse, setStreamedResponse] = useState("");
  const [streamStatus, setStreamStatus] = useState("Idle");
  const [activeGenerationId, setActiveGenerationId] = useState<number | null>(null);
  const [streamError, setStreamError] = useState("");
  const [receivedChunkCount, setReceivedChunkCount] = useState(0);
  const socketRef = useRef<WebSocket | null>(null);
  const activeGenerationRef = useRef<number | null>(null);
  const streamCommandRef = useRef<StreamCommand>("idle");

  const [microphoneStatus, setMicrophoneStatus] = useState("Inactive");
  const [microphoneError, setMicrophoneError] = useState("");
  const microphoneRef = useRef<MicrophoneController | null>(null);
  const microphoneRequestRef = useRef(0);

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

        setActiveGenerationId(data.generation_id);
        setStreamedResponse("");
        setReceivedChunkCount(0);
        setStreamError("");
        setStreamStatus("Streaming");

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

        streamCommandRef.current = "idle";

        setStreamStatus("Completed");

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

      setActiveGenerationId(null);
      setSocketStatus("Error");
      setStreamStatus("Connection Error");
    };

    return () => {
      if (socketRef.current === socket) {
        socketRef.current = null;
      }

      socket.close();
    };
  }, []);
  
  useEffect(() => {
    return () => {
      microphoneRequestRef.current++;
      microphoneRef.current?.stop();
      microphoneRef.current = null;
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
    activeGenerationRef.current = null;

    setActiveGenerationId(null);
    setStreamStatus("Interrupting");

    socket.send(
      JSON.stringify({
        type: "interrupt"
      })
    );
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
      await controller.start();

      if (requestId !== microphoneRequestRef.current) {
        return;
      }

      setMicrophoneStatus("Active");
    } catch (error) {
      if (requestId !== microphoneRequestRef.current) {
        return;
      }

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

    microphoneRef.current?.stop();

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
