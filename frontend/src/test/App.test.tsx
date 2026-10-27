// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import App from "../App";

class MockWebSocket {
  static OPEN = 1;

  static instances: MockWebSocket[] = [];

  readyState = 0;

  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;

  send = vi.fn();

  close = vi.fn(() => {
    this.readyState = 3;
  });

  constructor(_url: string) {
    MockWebSocket.instances.push(this);
  }

  open() {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.();
  }
  
  disconnect() {
    this.readyState = 3;
    this.onclose?.();
  }
  
  fail() {
    this.onerror?.();
  }
  
  receive(data: object) {
    this.onmessage?.({
      data: JSON.stringify(data)
    } as MessageEvent);
  }
  
  receiveRaw(data: string) {
    this.onmessage?.({
      data
    } as MessageEvent);
  }

}

vi.stubGlobal("WebSocket", MockWebSocket);

vi.stubGlobal(
  "fetch",
  vi.fn().mockResolvedValue({
    json: async () => ({ status: "healthy" })
  })
);

afterEach(() => {
  cleanup();
  MockWebSocket.instances = [];
  vi.clearAllMocks();
});

it("renders the InterruptGuard interface", () => {
  render(<App />);

  expect(
    screen.getByRole("heading", {
      name: "InterruptGuard"
    })
  ).toBeInTheDocument();

  expect(
    screen.getByRole("heading", {
      name: "System Status"
    })
  ).toBeInTheDocument();

  expect(
    screen.getByRole("heading", {
      name: "WebSocket Communication Test"
    })
  ).toBeInTheDocument();

  expect(
    screen.getByRole("heading", {
      name: "AI Streaming Test"
    })
  ).toBeInTheDocument();

  expect(
    screen.getByRole("button", {
      name: "Start Streaming"
    })
  ).toBeDisabled();

  expect(
    screen.getByRole("button", {
      name: "Interrupt"
    })
  ).toBeDisabled();

  expect(screen.getByText("No response yet")).toBeInTheDocument();
});

it("updates the interface when the WebSocket connects", () => {
  render(<App />);

  expect(screen.getByText("Disconnected")).toBeInTheDocument();

  const socket = MockWebSocket.instances[0];

  expect(socket).toBeDefined();

  act(() => {
    socket.open();
  });

  expect(screen.getByText("Connected")).toBeInTheDocument();

  expect(
    screen.getByRole("button", {
      name: "Start Streaming"
    })
  ).toBeEnabled();

  expect(
    screen.getByRole("button", {
      name: "Interrupt"
    })
  ).toBeDisabled();
});

it("sends the start streaming command and prevents duplicate starts", () => {
  render(<App />);

  const socket = MockWebSocket.instances[0];

  expect(socket).toBeDefined();

  act(() => {
    socket.open();
  });

  const startButton = screen.getByRole("button", {
    name: "Start Streaming"
  });

  const interruptButton = screen.getByRole("button", {
    name: "Interrupt"
  });

  expect(startButton).toBeEnabled();
  expect(interruptButton).toBeDisabled();

  fireEvent.click(startButton);

  expect(socket.send).toHaveBeenCalledTimes(1);

  expect(socket.send).toHaveBeenCalledWith(
    JSON.stringify({
      type: "start_streaming"
    })
  );

  expect(screen.getByText("Starting", { exact: true })).toBeInTheDocument();

  expect(startButton).toBeDisabled();
  expect(interruptButton).toBeDisabled();

  fireEvent.click(startButton);

  expect(socket.send).toHaveBeenCalledTimes(1);
});

it("transitions to streaming when the backend acknowledges generation", () => {
  render(<App />);

  const socket = MockWebSocket.instances[0];

  act(() => {
    socket.open();
  });

  const startButton = screen.getByRole("button", {
    name: "Start Streaming"
  });

  const interruptButton = screen.getByRole("button", {
    name: "Interrupt"
  });

  fireEvent.click(startButton);

  expect(socket.send).toHaveBeenCalledWith(
    JSON.stringify({
      type: "start_streaming"
    })
  );

  expect(
    screen.getByText("Starting", { exact: true })
  ).toBeInTheDocument();

  act(() => {
    socket.receive({
      type: "generation_started",
      generation_id: 1
    });
  });

  expect(
    screen.getByText("Streaming", { exact: true })
  ).toBeInTheDocument();

  expect(
    screen.getByText("1", { exact: true })
  ).toBeInTheDocument();

  expect(startButton).toBeDisabled();
  expect(interruptButton).toBeEnabled();

  expect(
    screen.getByText("0 / 5")
  ).toBeInTheDocument();

  expect(
    screen.getByText("No response yet")
  ).toBeInTheDocument();
});

it("accepts chunks only from the active generation", () => {
  render(<App />);

  const socket = MockWebSocket.instances[0];

  act(() => {
    socket.open();
  });

  const startButton = screen.getByRole("button", {
    name: "Start Streaming"
  });

  fireEvent.click(startButton);

  act(() => {
    socket.receive({
      type: "generation_started",
      generation_id: 5
    });
  });

  expect(
    screen.getByText("Streaming", { exact: true })
  ).toBeInTheDocument();

  act(() => {
    socket.receive({
      type: "ai_chunk",
      generation_id: 5,
      content: "Hello!"
    });
  });

  expect(
    screen.getByText("Hello!", { exact: true })
  ).toBeInTheDocument();

  expect(
    screen.getByText("1 / 5")
  ).toBeInTheDocument();

  act(() => {
    socket.receive({
      type: "ai_chunk",
      generation_id: 4,
      content: "Obsolete response"
    });
  });

  expect(
    screen.queryByText("Obsolete response")
  ).not.toBeInTheDocument();

  expect(
    screen.getByText("Hello!", { exact: true })
  ).toBeInTheDocument();

  expect(
    screen.getByText("1 / 5")
  ).toBeInTheDocument();

  act(() => {
    socket.receive({
      type: "ai_chunk",
      generation_id: 5,
      content: " This is"
    });
  });

  expect(
    screen.getByText("Hello! This is", { exact: true })
  ).toBeInTheDocument();

  expect(
    screen.getByText("2 / 5")
  ).toBeInTheDocument();
});

it("rejects obsolete chunks immediately after interruption", () => {
  render(<App />);

  const socket = MockWebSocket.instances[0];

  act(() => {
    socket.open();
  });

  const startButton = screen.getByRole("button", {
    name: "Start Streaming"
  });

  const interruptButton = screen.getByRole("button", {
    name: "Interrupt"
  });

  fireEvent.click(startButton);

  act(() => {
    socket.receive({
      type: "generation_started",
      generation_id: 5
    });
  });

  act(() => {
    socket.receive({
      type: "ai_chunk",
      generation_id: 5,
      content: "Hello!"
    });
  });

  expect(
    screen.getByText("Hello!", { exact: true })
  ).toBeInTheDocument();

  expect(
    screen.getByText("1 / 5")
  ).toBeInTheDocument();

  fireEvent.click(interruptButton);

  expect(socket.send).toHaveBeenCalledWith(
    JSON.stringify({
      type: "interrupt"
    })
  );

  expect(
    screen.getByText("Interrupting", { exact: true })
  ).toBeInTheDocument();

  expect(interruptButton).toBeDisabled();

  act(() => {
    socket.receive({
      type: "ai_chunk",
      generation_id: 5,
      content: " Obsolete chunk"
    });
  });

  expect(
    screen.queryByText("Hello! Obsolete chunk", { exact: true })
  ).not.toBeInTheDocument();

  expect(
    screen.getByText("Hello!", { exact: true })
  ).toBeInTheDocument();

  expect(
    screen.getByText("1 / 5")
  ).toBeInTheDocument();

  act(() => {
    socket.receive({
      type: "interruption_acknowledged"
    });
  });

  expect(
    screen.getByText("Interrupted", { exact: true })
  ).toBeInTheDocument();

  expect(startButton).toBeEnabled();

  expect(interruptButton).toBeDisabled();

  act(() => {
    socket.receive({
      type: "ai_chunk",
      generation_id: 5,
      content: " Another obsolete chunk"
    });
  });

  expect(
    screen.getByText("Hello!", { exact: true })
  ).toBeInTheDocument();

  expect(
    screen.getByText("1 / 5")
  ).toBeInTheDocument();
});

it("recovers after interruption without accepting obsolete generation messages", () => {
  render(<App />);

  const socket = MockWebSocket.instances[0];

  act(() => {
    socket.open();
  });

  const startButton = screen.getByRole("button", {
    name: "Start Streaming"
  });

  const interruptButton = screen.getByRole("button", {
    name: "Interrupt"
  });

  fireEvent.click(startButton);

  act(() => {
    socket.receive({
      type: "generation_started",
      generation_id: 5
    });
  });

  act(() => {
    socket.receive({
      type: "ai_chunk",
      generation_id: 5,
      content: "Old response"
    });
  });

  expect(screen.getByText("Old response")).toBeInTheDocument();
  expect(screen.getByText("1 / 5")).toBeInTheDocument();

  fireEvent.click(interruptButton);

  act(() => {
    socket.receive({
      type: "interruption_acknowledged"
    });
  });

  expect(
    screen.getByText("Interrupted", { exact: true })
  ).toBeInTheDocument();

  expect(startButton).toBeEnabled();

  fireEvent.click(startButton);

  expect(socket.send).toHaveBeenLastCalledWith(
    JSON.stringify({
      type: "start_streaming"
    })
  );

  expect(
    screen.getByText("Starting", { exact: true })
  ).toBeInTheDocument();

  act(() => {
    socket.receive({
      type: "generation_started",
      generation_id: 7
    });
  });

  expect(
    screen.getByText("Streaming", { exact: true })
  ).toBeInTheDocument();

  expect(screen.getByText("7", { exact: true })).toBeInTheDocument();

  expect(screen.queryByText("Old response")).not.toBeInTheDocument();
  expect(screen.getByText("0 / 5")).toBeInTheDocument();

  act(() => {
    socket.receive({
      type: "ai_chunk",
      generation_id: 5,
      content: " Obsolete data"
    });

    socket.receive({
      type: "stream_complete",
      generation_id: 5
    });
  });

  expect(
    screen.getByText("Streaming", { exact: true })
  ).toBeInTheDocument();

  expect(screen.getByText("0 / 5")).toBeInTheDocument();

  expect(
    screen.queryByText("Obsolete data", { exact: false })
  ).not.toBeInTheDocument();

  act(() => {
    socket.receive({
      type: "ai_chunk",
      generation_id: 7,
      content: "New response"
    });
  });

  expect(screen.getByText("New response")).toBeInTheDocument();
  expect(screen.getByText("1 / 5")).toBeInTheDocument();

  act(() => {
    socket.receive({
      type: "stream_complete",
      generation_id: 7
    });
  });

  expect(
    screen.getByText("Completed", { exact: true })
  ).toBeInTheDocument();

  expect(startButton).toBeEnabled();
  expect(interruptButton).toBeDisabled();
});

it("rejects late chunks and duplicate completion after streaming finishes", () => {
  render(<App />);

  const socket = MockWebSocket.instances[0];

  act(() => {
    socket.open();
  });

  const startButton = screen.getByRole("button", {
    name: "Start Streaming"
  });

  const interruptButton = screen.getByRole("button", {
    name: "Interrupt"
  });

  fireEvent.click(startButton);

  act(() => {
    socket.receive({
      type: "generation_started",
      generation_id: 7
    });
  });

  act(() => {
    socket.receive({
      type: "ai_chunk",
      generation_id: 7,
      content: "Hello!"
    });
  });

  expect(screen.getByText("Hello!", { exact: true })).toBeInTheDocument();
  expect(screen.getByText("1 / 5")).toBeInTheDocument();

  act(() => {
    socket.receive({
      type: "stream_complete",
      generation_id: 7
    });
  });

  expect(
    screen.getByText("Completed", { exact: true })
  ).toBeInTheDocument();

  expect(startButton).toBeEnabled();
  expect(interruptButton).toBeDisabled();

  act(() => {
    socket.receive({
      type: "ai_chunk",
      generation_id: 7,
      content: " Late chunk"
    });
  });

  expect(
    screen.getByText("Hello!", { exact: true })
  ).toBeInTheDocument();

  expect(
    screen.queryByText("Hello! Late chunk", { exact: true })
  ).not.toBeInTheDocument();

  expect(screen.getByText("1 / 5")).toBeInTheDocument();

  act(() => {
    socket.receive({
      type: "stream_complete",
      generation_id: 7
    });
  });

  expect(
    screen.getByText("Completed", { exact: true })
  ).toBeInTheDocument();

  expect(startButton).toBeEnabled();
  expect(interruptButton).toBeDisabled();
});

it("ignores malformed WebSocket messages without disrupting an active stream", () => {
  render(<App />);

  const socket = MockWebSocket.instances[0];

  act(() => {
    socket.open();
  });

  const startButton = screen.getByRole("button", {
    name: "Start Streaming"
  });

  const interruptButton = screen.getByRole("button", {
    name: "Interrupt"
  });

  fireEvent.click(startButton);

  act(() => {
    socket.receive({
      type: "generation_started",
      generation_id: 9
    });
  });

  act(() => {
    socket.receive({
      type: "ai_chunk",
      generation_id: 9,
      content: "Hello!"
    });
  });

  expect(
    screen.getByText("Hello!", { exact: true })
  ).toBeInTheDocument();

  expect(screen.getByText("1 / 5")).toBeInTheDocument();

  const consoleErrorSpy = vi
    .spyOn(console, "error")
    .mockImplementation(() => {});

  try {
    act(() => {
      socket.receiveRaw("{invalid-json");
      socket.receiveRaw("null");
      socket.receiveRaw("[]");
      socket.receiveRaw(JSON.stringify({ content: "Missing type" }));

      socket.receive({
        type: "ai_chunk",
        generation_id: 9
      });

      socket.receive({
        type: "ai_chunk",
        generation_id: "9",
        content: "Invalid generation ID"
      });

      socket.receive({
        type: "ai_chunk",
        generation_id: 9,
        content: 123
      });
    });

    expect(consoleErrorSpy).toHaveBeenCalled();

    expect(
      screen.getByText("Streaming", { exact: true })
    ).toBeInTheDocument();

    expect(
      screen.getByText("Hello!", { exact: true })
    ).toBeInTheDocument();

    expect(screen.getByText("1 / 5")).toBeInTheDocument();

    expect(interruptButton).toBeEnabled();

    act(() => {
      socket.receive({
        type: "ai_chunk",
        generation_id: 9,
        content: " This is still working."
      });
    });

    expect(
      screen.getByText("Hello! This is still working.", {
        exact: true
      })
    ).toBeInTheDocument();

    expect(screen.getByText("2 / 5")).toBeInTheDocument();

    act(() => {
      socket.receive({
        type: "stream_complete",
        generation_id: 9
      });
    });

    expect(
      screen.getByText("Completed", { exact: true })
    ).toBeInTheDocument();

    expect(startButton).toBeEnabled();
    expect(interruptButton).toBeDisabled();
  } finally {
    consoleErrorSpy.mockRestore();
  }
});

it("invalidates the active generation when the WebSocket disconnects", () => {
  render(<App />);

  const socket = MockWebSocket.instances[0];

  act(() => {
    socket.open();
  });

  const startButton = screen.getByRole("button", {
    name: "Start Streaming"
  });

  const interruptButton = screen.getByRole("button", {
    name: "Interrupt"
  });

  fireEvent.click(startButton);

  act(() => {
    socket.receive({
      type: "generation_started",
      generation_id: 11
    });
  });

  act(() => {
    socket.receive({
      type: "ai_chunk",
      generation_id: 11,
      content: "Hello!"
    });
  });

  expect(
    screen.getByText("Streaming", { exact: true })
  ).toBeInTheDocument();

  expect(
    screen.getByText("Hello!", { exact: true })
  ).toBeInTheDocument();

  expect(screen.getByText("1 / 5")).toBeInTheDocument();

  act(() => {
    socket.disconnect();
  });

  
  expect(
    screen.getAllByText("Disconnected", { exact: true })
  ).toHaveLength(2);


  expect(
    screen.getByText("None", { exact: true })
  ).toBeInTheDocument();

  expect(startButton).toBeDisabled();
  expect(interruptButton).toBeDisabled();

  act(() => {
    socket.receive({
      type: "ai_chunk",
      generation_id: 11,
      content: " Late chunk"
    });

    socket.receive({
      type: "stream_complete",
      generation_id: 11
    });
  });

  expect(
    screen.getByText("Hello!", { exact: true })
  ).toBeInTheDocument();

  expect(
    screen.queryByText("Hello! Late chunk", { exact: true })
  ).not.toBeInTheDocument();

  expect(screen.getByText("1 / 5")).toBeInTheDocument();

  expect(startButton).toBeDisabled();
  expect(interruptButton).toBeDisabled();
});

it("invalidates the active generation when a WebSocket error occurs", () => {
  render(<App />);

  const socket = MockWebSocket.instances[0];

  act(() => {
    socket.open();
  });

  const startButton = screen.getByRole("button", {
    name: "Start Streaming"
  });

  const interruptButton = screen.getByRole("button", {
    name: "Interrupt"
  });

  fireEvent.click(startButton);

  act(() => {
    socket.receive({
      type: "generation_started",
      generation_id: 13
    });
  });

  act(() => {
    socket.receive({
      type: "ai_chunk",
      generation_id: 13,
      content: "Hello!"
    });
  });

  expect(
    screen.getByText("Streaming", { exact: true })
  ).toBeInTheDocument();

  expect(screen.getByText("1 / 5")).toBeInTheDocument();

  act(() => {
    socket.fail();
  });

  expect(
    screen.getByText("Connection Error", { exact: true })
  ).toBeInTheDocument();

  expect(
    screen.getByText("Error", { exact: true })
  ).toBeInTheDocument();

  expect(
    screen.getByText("None", { exact: true })
  ).toBeInTheDocument();

  expect(startButton).toBeDisabled();
  expect(interruptButton).toBeDisabled();

  act(() => {
    socket.receive({
      type: "ai_chunk",
      generation_id: 13,
      content: " Late chunk"
    });

    socket.receive({
      type: "stream_complete",
      generation_id: 13
    });
  });

  expect(
    screen.getByText("Hello!", { exact: true })
  ).toBeInTheDocument();

  expect(
    screen.queryByText("Hello! Late chunk", { exact: true })
  ).not.toBeInTheDocument();

  expect(screen.getByText("1 / 5")).toBeInTheDocument();

  expect(
    screen.getByText("Connection Error", { exact: true })
  ).toBeInTheDocument();

  expect(startButton).toBeDisabled();
  expect(interruptButton).toBeDisabled();
});

it("keeps the microphone inactive when permission resolves after cancellation", async () => {
  let resolvePermission!: (stream: MediaStream) => void;

  const pendingPermission = new Promise<MediaStream>((resolve) => {
    resolvePermission = resolve;
  });

  const stopTrack = vi.fn();

  const mockStream = {
    getTracks: vi.fn(() => [
      {
        stop: stopTrack,
        readyState: "live"
      }
    ]),
    getAudioTracks: vi.fn(() => [
      {
        stop: stopTrack,
        readyState: "live"
      }
    ])
  } as unknown as MediaStream;

  const getUserMediaMock = vi.fn().mockReturnValue(pendingPermission);

  const originalMediaDevices = navigator.mediaDevices;

  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: getUserMediaMock
    }
  });

  try {
    render(<App />);

    const startButton = screen.getByRole("button", {
      name: "Start Microphone"
    });

    fireEvent.click(startButton);

    expect(
      screen.getByText("Requesting Permission", { exact: true })
    ).toBeInTheDocument();

    expect(getUserMediaMock).toHaveBeenCalledTimes(1);

    const cancelButton = screen.getByRole("button", {
      name: "Cancel Microphone Request"
    });

    fireEvent.click(cancelButton);

    expect(
      screen.getByText("Inactive", { exact: true })
    ).toBeInTheDocument();

    expect(startButton).toBeEnabled();

    await act(async () => {
      resolvePermission(mockStream);
      await pendingPermission;
    });

    expect(stopTrack).toHaveBeenCalledTimes(1);

    expect(
      screen.getByText("Inactive", { exact: true })
    ).toBeInTheDocument();

    expect(
      screen.queryByText("Active", { exact: true })
    ).not.toBeInTheDocument();

    expect(startButton).toBeEnabled();

    expect(
      screen.queryByRole("alert")
    ).not.toBeInTheDocument();
  } finally {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: originalMediaDevices
    });
  }
});
