
import { useEffect, useRef, useState } from "react";
import "./App.css";

function App() {
  const [backendStatus, setBackendStatus] = useState("Checking...");
  const [socketStatus, setSocketStatus] = useState("Disconnected");
  const [message, setMessage] = useState("");
  const [receivedMessage, setReceivedMessage] = useState("");

  const socketRef = useRef<WebSocket | null>(null);

  // Check FastAPI health
  useEffect(() => {
    fetch("http://127.0.0.1:8000/health")
      .then((response) => response.json())
      .then((data) => setBackendStatus(data.status))
      .catch(() => setBackendStatus("Disconnected"));
  }, []);

  // Establish WebSocket connection
  useEffect(() => {
    const socket = new WebSocket("ws://127.0.0.1:8000/ws");

    socketRef.current = socket;

    socket.onopen = () => {
      setSocketStatus("Connected");
      console.log("WebSocket connected");
    };

    socket.onmessage = (event) => {
      const data = JSON.parse(event.data);
      setReceivedMessage(data.content);
    };

    socket.onclose = () => {
      setSocketStatus("Disconnected");
      console.log("WebSocket disconnected");
    };

    socket.onerror = () => {
      setSocketStatus("Error");
    };

    return () => {
      socket.close();
      socketRef.current = null;
    };
  }, []);

  // Send message to backend
  function sendMessage() {
    if (
      socketRef.current &&
      socketRef.current.readyState === WebSocket.OPEN
    ) {
      socketRef.current.send(message);
      setMessage("");
    }
  }

  return (
    <main style={{ padding: "40px", fontFamily: "Arial" }}>
      <h1>InterruptGuard</h1>

      <p>Real-Time Speech Interruption and Recovery System</p>

      <hr />

      <h2>System Status</h2>

      <p>Backend: <strong>{backendStatus}</strong></p>

      <p>WebSocket: <strong>{socketStatus}</strong></p>

      <hr />

      <h2>WebSocket Communication Test</h2>

      <input
        type="text"
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        placeholder="Enter a message"
      />

      <button onClick={sendMessage}>
        Send
      </button>

      <p>
        Backend Response: <strong>{receivedMessage}</strong>
      </p>
    </main>
  );
}

export default App;
