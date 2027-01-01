// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { AudioPlaybackController } from "../audio/playback";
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

beforeEach(() => {
  vi.stubGlobal("WebSocket", MockWebSocket);

  vi.stubGlobal(
    "AudioWorkletNode",
    vi.fn(function () {
      return {
        port: {
          onmessage: null,
          close: vi.fn()
        },
        connect: vi.fn(),
        disconnect: vi.fn()
      };
    })
  );

  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      json: async () => ({ status: "healthy" })
    })
  );
});

afterEach(() => {
  cleanup();
  MockWebSocket.instances = [];
  vi.unstubAllGlobals();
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

it("displays live audio levels and resets them when the microphone stops", async () => {
  const stopTrack = vi.fn();

  const mockTrack = {
    readyState: "live",
    stop: stopTrack
  };

  const mockStream = {
    getTracks: vi.fn(() => [mockTrack]),
    getAudioTracks: vi.fn(() => [mockTrack])
  } as unknown as MediaStream;

  const getUserMediaMock = vi.fn().mockResolvedValue(mockStream);

  const mockAnalyser = {
    fftSize: 2048,
    getFloatTimeDomainData: vi.fn((data: Float32Array) => {
      data.fill(0.5);
    })
  };

  const mockPcmSource = {
    connect: vi.fn(),
    disconnect: vi.fn()
  };
  const mockSource = {
    connect: vi.fn(),
    disconnect: vi.fn()
  };

  const mockPcmAudioContext = {
    audioWorklet: {
      addModule: vi.fn().mockResolvedValue(undefined)
    },
    state: "running",
    destination: {},
    resume: vi.fn().mockResolvedValue(undefined),
    createMediaStreamSource: vi.fn(() => mockPcmSource),
    createGain: vi.fn(() => ({
      gain: { value: 1 },
      connect: vi.fn(),
      disconnect: vi.fn()
    })),
    close: vi.fn().mockResolvedValue(undefined)
  };
  const mockAudioContext = {
    audioWorklet: {
      addModule: vi.fn().mockResolvedValue(undefined)
    },
    state: "running",
    destination: {},
    resume: vi.fn().mockResolvedValue(undefined),
    createMediaStreamSource: vi.fn(() => mockSource),
    createAnalyser: vi.fn(() => mockAnalyser),
    createGain: vi.fn(() => ({
      gain: { value: 1 },
      connect: vi.fn(),
      disconnect: vi.fn()
    })),
    close: vi.fn().mockResolvedValue(undefined)
  };

  let scheduledFrame: FrameRequestCallback | null = null;

  const requestFrameMock = vi.fn((callback: FrameRequestCallback) => {
    scheduledFrame = callback;
    return 1;
  });

  const cancelFrameMock = vi.fn();

      let audioContextCall = 0;

  vi.stubGlobal(
    "AudioContext",
    vi.fn(function () {
      audioContextCall++;

      return audioContextCall === 1
        ? mockPcmAudioContext
        : mockAudioContext;
    })
  );

  vi.stubGlobal("requestAnimationFrame", requestFrameMock);
  vi.stubGlobal("cancelAnimationFrame", cancelFrameMock);

  const originalMediaDevices = navigator.mediaDevices;

  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: getUserMediaMock
    }
  });

  try {
    render(<App />);


    const socket = MockWebSocket.instances[0];

    act(() => {
      socket.open();
    });
fireEvent.click(
      screen.getByRole("button", {
        name: "Start Microphone"
      })
    );

    await waitFor(() => {
      expect(
        screen.getByText("Active", { exact: true })
      ).toBeInTheDocument();
    });

    expect(requestFrameMock).toHaveBeenCalledTimes(1);
    expect(scheduledFrame).not.toBeNull();

    const frame = scheduledFrame as FrameRequestCallback | null;

    await act(async () => {
      frame?.(16);
    });

    expect(screen.getByText("Audio Level: 50%")).toBeInTheDocument();

    const progress = screen.getByRole("progressbar", {
      name: "Microphone audio level"
    });

    expect(progress).toHaveAttribute("value", "0.5");

    fireEvent.click(
      screen.getByRole("button", {
        name: "Stop Microphone"
      })
    );

    expect(screen.getByText("Audio Level: 0%")).toBeInTheDocument();

    expect(stopTrack).toHaveBeenCalledTimes(1);
    expect(mockSource.disconnect).toHaveBeenCalledTimes(1);
    expect(mockAudioContext.close).toHaveBeenCalledTimes(1);
    expect(cancelFrameMock).toHaveBeenCalled();
  } finally {
    cleanup();

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: originalMediaDevices
    });
  }
});

it("updates voice activity from live microphone levels and resets it on stop", async () => {
  const mockTrack = {
    readyState: "live",
    stop: vi.fn()
  };

  const mockStream = {
    getTracks: vi.fn(() => [mockTrack]),
    getAudioTracks: vi.fn(() => [mockTrack])
  } as unknown as MediaStream;

  const getUserMediaMock = vi.fn().mockResolvedValue(mockStream);

  let currentSample = 0;

  const mockAnalyser = {
    fftSize: 2048,
    getFloatTimeDomainData: vi.fn((data: Float32Array) => {
      data.fill(currentSample);
    })
  };

  const mockPcmSource = {
    connect: vi.fn(),
    disconnect: vi.fn()
  };
  const mockSource = {
    connect: vi.fn(),
    disconnect: vi.fn()
  };

  const mockPcmAudioContext = {
    audioWorklet: {
      addModule: vi.fn().mockResolvedValue(undefined)
    },
    state: "running",
    destination: {},
    resume: vi.fn().mockResolvedValue(undefined),
    createMediaStreamSource: vi.fn(() => mockPcmSource),
    createGain: vi.fn(() => ({
      gain: { value: 1 },
      connect: vi.fn(),
      disconnect: vi.fn()
    })),
    close: vi.fn().mockResolvedValue(undefined)
  };

  const mockAudioContext = {
    createMediaStreamSource: vi.fn(() => mockSource),
    createAnalyser: vi.fn(() => mockAnalyser),
    close: vi.fn().mockResolvedValue(undefined)
  };

  const scheduledFrames: FrameRequestCallback[] = [];
  let nextFrameId = 0;

  const requestFrameMock = vi.fn((callback: FrameRequestCallback) => {
    scheduledFrames.push(callback);
    return ++nextFrameId;
  });

  const cancelFrameMock = vi.fn();

      let audioContextCall = 0;

      vi.stubGlobal(
        "AudioContext",
        vi.fn(function () {
          audioContextCall++;

          return audioContextCall === 1
          ? mockPcmAudioContext
          : mockAudioContext;
        })
      );

  vi.stubGlobal("requestAnimationFrame", requestFrameMock);
  vi.stubGlobal("cancelAnimationFrame", cancelFrameMock);

  const originalMediaDevices = navigator.mediaDevices;

  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: getUserMediaMock
    }
  });

  try {
    render(<App />);


    const socket = MockWebSocket.instances[0];

    act(() => {
      socket.open();
    });
expect(
      screen.getByText("Voice Activity: Silence")
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Start Microphone"
      })
    );

    await waitFor(() => {
      expect(
        screen.getByText("Active", { exact: true })
      ).toBeInTheDocument();
    });


    const runNextFrame = async (timestamp: number) => {
      const frame = scheduledFrames.shift();

      expect(frame).toBeDefined();

      await act(async () => {
        frame?.(timestamp);
      });
    };

    currentSample = 0.02;
    await runNextFrame(16);

    expect(
      screen.getByText("Voice Activity: Silence")
    ).toBeInTheDocument();

    currentSample = 0.12;

    await runNextFrame(32);

    expect(
      screen.getByText("Voice Activity: Silence")
    ).toBeInTheDocument();

    await runNextFrame(48);

    expect(
      screen.getByText("Voice Activity: Silence")
    ).toBeInTheDocument();

    await runNextFrame(64);

    expect(
      screen.getByText("Voice Activity: Speech Detected")
    ).toBeInTheDocument();

    currentSample = 0.01;

    await runNextFrame(80);

    expect(
      screen.getByText("Voice Activity: Silence")
    ).toBeInTheDocument();

    currentSample = 0.2;

    await runNextFrame(96);

    expect(
      screen.getByText("Voice Activity: Silence")
    ).toBeInTheDocument();

    await runNextFrame(112);

    expect(
      screen.getByText("Voice Activity: Silence")
    ).toBeInTheDocument();

    await runNextFrame(128);

    expect(
      screen.getByText("Voice Activity: Speech Detected")
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Stop Microphone"
      })
    );

    expect(
      screen.getByText("Voice Activity: Silence")
    ).toBeInTheDocument();

    expect(
      screen.getByText("Audio Level: 0%")
    ).toBeInTheDocument();

    expect(mockTrack.stop).toHaveBeenCalledTimes(1);
    expect(mockSource.disconnect).toHaveBeenCalledTimes(1);
    expect(mockAudioContext.close).toHaveBeenCalledTimes(1);
    expect(cancelFrameMock).toHaveBeenCalled();

  } finally {
    cleanup();

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: originalMediaDevices
    });
  }
});


it("interrupts active streaming once when microphone speech is confirmed", async () => {
  const stopSpy = vi.spyOn(AudioPlaybackController.prototype, "stop");
  const mockTrack = {
    readyState: "live",
    stop: vi.fn()
  };

  const mockStream = {
    getTracks: vi.fn(() => [mockTrack]),
    getAudioTracks: vi.fn(() => [mockTrack])
  } as unknown as MediaStream;

  const getUserMediaMock = vi.fn().mockResolvedValue(mockStream);

  let currentSample = 0;

  const mockAnalyser = {
    fftSize: 2048,
    getFloatTimeDomainData: vi.fn((data: Float32Array) => {
      data.fill(currentSample);
    })
  };

  const mockSource = {
    connect: vi.fn(),
    disconnect: vi.fn()
  };

  const mockAudioContext = {
    audioWorklet: {
      addModule: vi.fn().mockResolvedValue(undefined)
    },
    state: "running",
    destination: {},
    resume: vi.fn().mockResolvedValue(undefined),
    createMediaStreamSource: vi.fn(() => mockSource),
    createAnalyser: vi.fn(() => mockAnalyser),
    createGain: vi.fn(() => ({
      gain: { value: 1 },
      connect: vi.fn(),
      disconnect: vi.fn()
    })),
    close: vi.fn().mockResolvedValue(undefined)
  };

  const scheduledFrames: FrameRequestCallback[] = [];
  let nextFrameId = 0;

  const requestFrameMock = vi.fn((callback: FrameRequestCallback) => {
    scheduledFrames.push(callback);
    return ++nextFrameId;
  });

  const cancelFrameMock = vi.fn();

  vi.stubGlobal(
    "AudioContext",
    vi.fn(function () {
      return mockAudioContext;
    })
  );

  vi.stubGlobal("requestAnimationFrame", requestFrameMock);
  vi.stubGlobal("cancelAnimationFrame", cancelFrameMock);

  const originalMediaDevices = navigator.mediaDevices;

  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: getUserMediaMock
    }
  });

  try {
    render(<App />);

    const socket = MockWebSocket.instances[0];

    act(() => {
      socket.open();
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Start Streaming"
      })
    );

    expect(socket.send).toHaveBeenCalledWith(
      JSON.stringify({
        type: "start_streaming"
      })
    );

    act(() => {
      socket.receive({
        type: "generation_started",
        generation_id: 21
      });

      socket.receive({
        type: "ai_chunk",
        generation_id: 21,
        content: "Original response"
      });
    });

    expect(
      screen.getByText("Streaming", { exact: true })
    ).toBeInTheDocument();

    expect(
      screen.getByText("Original response", { exact: true })
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Start Microphone"
      })
    );

    await waitFor(() => {
      expect(
        screen.getByText("Active", { exact: true })
      ).toBeInTheDocument();
    });

    const runNextFrame = async (timestamp: number) => {
      const frame = scheduledFrames.shift();

      expect(frame).toBeDefined();

      await act(async () => {
        frame?.(timestamp);
      });
    };

    currentSample = 0.12;

    await runNextFrame(16);
    await runNextFrame(32);

    expect(socket.send).toHaveBeenCalledTimes(1);

    await runNextFrame(48);

    expect(socket.send).toHaveBeenCalledTimes(2);

    expect(socket.send).toHaveBeenLastCalledWith(
      JSON.stringify({
        type: "interrupt"
      })
    );

    expect(
      screen.getByText("Interrupting", { exact: true })
    ).toBeInTheDocument();
    expect(stopSpy).toHaveBeenCalledTimes(1);

    expect(
      screen.getByText("None", { exact: true })
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: "Interrupt"
      })
    ).toBeDisabled();

    await runNextFrame(64);
    await runNextFrame(80);

    expect(socket.send).toHaveBeenCalledTimes(2);

    act(() => {
      socket.receive({
        type: "ai_chunk",
        generation_id: 21,
        content: " Obsolete chunk"
      });
    });

    expect(
      screen.getByText("Original response", { exact: true })
    ).toBeInTheDocument();

    expect(
      screen.queryByText("Original response Obsolete chunk", {
        exact: true
      })
    ).not.toBeInTheDocument();

    expect(screen.getByText("1 / 5")).toBeInTheDocument();

    currentSample = 0.01;
    await runNextFrame(96);

    currentSample = 0.12;

    await runNextFrame(112);
    await runNextFrame(128);
    await runNextFrame(144);

    expect(socket.send).toHaveBeenCalledTimes(2);
    expect(stopSpy).toHaveBeenCalledTimes(1);

    act(() => {
      socket.receive({
        type: "interruption_acknowledged"
      });
    });

    expect(
      screen.getByText("Interrupted", { exact: true })
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Stop Microphone"
      })
    );

    expect(mockTrack.stop).toHaveBeenCalledTimes(1);
    expect(cancelFrameMock).toHaveBeenCalled();
  } finally {
    stopSpy.mockRestore();
    cleanup();

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: originalMediaDevices
    });
  }
});

it("does not interrupt when microphone speech starts without active streaming", async () => {
  const mockTrack = {
    readyState: "live",
    stop: vi.fn()
  };

  const mockStream = {
    getTracks: vi.fn(() => [mockTrack]),
    getAudioTracks: vi.fn(() => [mockTrack])
  } as unknown as MediaStream;

  const getUserMediaMock = vi.fn().mockResolvedValue(mockStream);

  const mockAnalyser = {
    fftSize: 2048,
    getFloatTimeDomainData: vi.fn((data: Float32Array) => {
      data.fill(0.12);
    })
  };

  const mockSource = {
    connect: vi.fn(),
    disconnect: vi.fn()
  };

  const mockAudioContext = {
    audioWorklet: {
      addModule: vi.fn().mockResolvedValue(undefined)
    },
    state: "running",
    destination: {},
    resume: vi.fn().mockResolvedValue(undefined),
    createMediaStreamSource: vi.fn(() => mockSource),
    createAnalyser: vi.fn(() => mockAnalyser),
    createGain: vi.fn(() => ({
      gain: { value: 1 },
      connect: vi.fn(),
      disconnect: vi.fn()
    })),
    close: vi.fn().mockResolvedValue(undefined)
  };

  const scheduledFrames: FrameRequestCallback[] = [];
  let nextFrameId = 0;

  vi.stubGlobal(
    "AudioContext",
    vi.fn(function () {
      return mockAudioContext;
    })
  );

  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn((callback: FrameRequestCallback) => {
      scheduledFrames.push(callback);
      return ++nextFrameId;
    })
  );

  vi.stubGlobal("cancelAnimationFrame", vi.fn());

  const originalMediaDevices = navigator.mediaDevices;

  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: getUserMediaMock
    }
  });

  try {
    render(<App />);

    const socket = MockWebSocket.instances[0];

    act(() => {
      socket.open();
    });

    expect(
      screen.getByText("Idle", { exact: true })
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Start Microphone"
      })
    );

    await waitFor(() => {
      expect(
        screen.getByText("Active", { exact: true })
      ).toBeInTheDocument();
    });

    const runNextFrame = async (timestamp: number) => {
      const frame = scheduledFrames.shift();

      expect(frame).toBeDefined();

      await act(async () => {
        frame?.(timestamp);
      });
    };

    await runNextFrame(16);
    await runNextFrame(32);
    await runNextFrame(48);

    expect(
      screen.getByText("Voice Activity: Speech Detected")
    ).toBeInTheDocument();

    expect(socket.send).not.toHaveBeenCalled();

    expect(
      screen.getByText("Idle", { exact: true })
    ).toBeInTheDocument();

    expect(
      screen.getByText("None", { exact: true })
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Stop Microphone"
      })
    );

    expect(mockTrack.stop).toHaveBeenCalledTimes(1);
  } finally {
    cleanup();

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: originalMediaDevices
    });
  }
});

it("does not interrupt when microphone speech starts while generation is starting", async () => {
  const mockTrack = {
    readyState: "live",
    stop: vi.fn()
  };

  const mockStream = {
    getTracks: vi.fn(() => [mockTrack]),
    getAudioTracks: vi.fn(() => [mockTrack])
  } as unknown as MediaStream;

  const getUserMediaMock = vi.fn().mockResolvedValue(mockStream);

  const mockAnalyser = {
    fftSize: 2048,
    getFloatTimeDomainData: vi.fn((data: Float32Array) => {
      data.fill(0.12);
    })
  };

  const mockSource = {
    connect: vi.fn(),
    disconnect: vi.fn()
  };

  const mockAudioContext = {
    audioWorklet: {
      addModule: vi.fn().mockResolvedValue(undefined)
    },
    state: "running",
    destination: {},
    resume: vi.fn().mockResolvedValue(undefined),
    createMediaStreamSource: vi.fn(() => mockSource),
    createAnalyser: vi.fn(() => mockAnalyser),
    createGain: vi.fn(() => ({
      gain: { value: 1 },
      connect: vi.fn(),
      disconnect: vi.fn()
    })),
    close: vi.fn().mockResolvedValue(undefined)
  };

  const scheduledFrames: FrameRequestCallback[] = [];
  let nextFrameId = 0;

  vi.stubGlobal(
    "AudioContext",
    vi.fn(function () {
      return mockAudioContext;
    })
  );

  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn((callback: FrameRequestCallback) => {
      scheduledFrames.push(callback);
      return ++nextFrameId;
    })
  );

  vi.stubGlobal("cancelAnimationFrame", vi.fn());

  const originalMediaDevices = navigator.mediaDevices;

  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: getUserMediaMock
    }
  });

  try {
    render(<App />);

    const socket = MockWebSocket.instances[0];

    act(() => {
      socket.open();
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Start Streaming"
      })
    );

    expect(socket.send).toHaveBeenCalledTimes(1);

    expect(socket.send).toHaveBeenCalledWith(
      JSON.stringify({
        type: "start_streaming"
      })
    );

    expect(
      screen.getByText("Starting", { exact: true })
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Start Microphone"
      })
    );

    await waitFor(() => {
      expect(
        screen.getByText("Active", { exact: true })
      ).toBeInTheDocument();
    });

    const runNextFrame = async (timestamp: number) => {
      const frame = scheduledFrames.shift();

      expect(frame).toBeDefined();

      await act(async () => {
        frame?.(timestamp);
      });
    };

    await runNextFrame(16);
    await runNextFrame(32);
    await runNextFrame(48);

    expect(
      screen.getByText("Voice Activity: Speech Detected")
    ).toBeInTheDocument();

    expect(socket.send).toHaveBeenCalledTimes(1);

    expect(
      screen.getByText("Starting", { exact: true })
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: "Interrupt"
      })
    ).toBeDisabled();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Stop Microphone"
      })
    );

    expect(mockTrack.stop).toHaveBeenCalledTimes(1);
  } finally {
    cleanup();

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: originalMediaDevices
    });
  }
});

it("interrupts a pending generation when speech was confirmed before generation started", async () => {
  const mockTrack = {
    readyState: "live",
    stop: vi.fn()
  };

  const mockStream = {
    getTracks: vi.fn(() => [mockTrack]),
    getAudioTracks: vi.fn(() => [mockTrack])
  } as unknown as MediaStream;

  const getUserMediaMock = vi.fn().mockResolvedValue(mockStream);

  const mockAnalyser = {
    fftSize: 2048,
    getFloatTimeDomainData: vi.fn((data: Float32Array) => {
      data.fill(0.12);
    })
  };

  const mockSource = {
    connect: vi.fn(),
    disconnect: vi.fn()
  };

  const mockAudioContext = {
    audioWorklet: {
      addModule: vi.fn().mockResolvedValue(undefined)
    },
    state: "running",
    destination: {},
    resume: vi.fn().mockResolvedValue(undefined),
    createMediaStreamSource: vi.fn(() => mockSource),
    createAnalyser: vi.fn(() => mockAnalyser),
    createGain: vi.fn(() => ({
      gain: { value: 1 },
      connect: vi.fn(),
      disconnect: vi.fn()
    })),
    close: vi.fn().mockResolvedValue(undefined)
  };

  const scheduledFrames: FrameRequestCallback[] = [];
  let nextFrameId = 0;

  vi.stubGlobal(
    "AudioContext",
    vi.fn(function () {
      return mockAudioContext;
    })
  );

  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn((callback: FrameRequestCallback) => {
      scheduledFrames.push(callback);
      return ++nextFrameId;
    })
  );

  vi.stubGlobal("cancelAnimationFrame", vi.fn());

  const originalMediaDevices = navigator.mediaDevices;

  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: getUserMediaMock
    }
  });

  try {
    render(<App />);

    const socket = MockWebSocket.instances[0];

    act(() => {
      socket.open();
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Start Streaming"
      })
    );

    expect(socket.send).toHaveBeenCalledTimes(1);

    expect(socket.send).toHaveBeenCalledWith(
      JSON.stringify({
        type: "start_streaming"
      })
    );

    expect(
      screen.getByText("Starting", { exact: true })
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Start Microphone"
      })
    );

    await waitFor(() => {
      expect(
        screen.getByText("Active", { exact: true })
      ).toBeInTheDocument();
    });

    const runNextFrame = async (timestamp: number) => {
      const frame = scheduledFrames.shift();

      expect(frame).toBeDefined();

      await act(async () => {
        frame?.(timestamp);
      });
    };

    await runNextFrame(16);
    await runNextFrame(32);
    await runNextFrame(48);

    expect(
      screen.getByText("Voice Activity: Speech Detected")
    ).toBeInTheDocument();

    expect(socket.send).toHaveBeenCalledTimes(1);

    expect(
      screen.getByText("Starting", { exact: true })
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: "Interrupt"
      })
    ).toBeDisabled();

    act(() => {
      socket.receive({
        type: "generation_started",
        generation_id: 31
      });
    });

    expect(socket.send).toHaveBeenCalledTimes(2);

    expect(socket.send).toHaveBeenLastCalledWith(
      JSON.stringify({
        type: "interrupt"
      })
    );

    expect(
      screen.getByText("Interrupting", { exact: true })
    ).toBeInTheDocument();

    expect(
      screen.getByText("None", { exact: true })
    ).toBeInTheDocument();

    act(() => {
      socket.receive({
        type: "ai_chunk",
        generation_id: 31,
        content: "Response that must be rejected"
      });
    });

    expect(
      screen.queryByText("Response that must be rejected")
    ).not.toBeInTheDocument();

    expect(
      screen.getByText("0 / 5")
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Stop Microphone"
      })
    );

    expect(mockTrack.stop).toHaveBeenCalledTimes(1);
  } finally {
    cleanup();

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: originalMediaDevices
    });
  }
});

it("clears a pending speech interruption before starting a new generation", async () => {
  const mockTrack = {
    readyState: "live",
    stop: vi.fn()
  };

  const mockStream = {
    getTracks: vi.fn(() => [mockTrack]),
    getAudioTracks: vi.fn(() => [mockTrack])
  } as unknown as MediaStream;

  const getUserMediaMock = vi.fn().mockResolvedValue(mockStream);

  const mockAnalyser = {
    fftSize: 2048,
    getFloatTimeDomainData: vi.fn((data: Float32Array) => {
      data.fill(0.12);
    })
  };

  const mockSource = {
    connect: vi.fn(),
    disconnect: vi.fn()
  };

  const mockAudioContext = {
    audioWorklet: {
      addModule: vi.fn().mockResolvedValue(undefined)
    },
    state: "running",
    destination: {},
    resume: vi.fn().mockResolvedValue(undefined),
    createMediaStreamSource: vi.fn(() => mockSource),
    createAnalyser: vi.fn(() => mockAnalyser),
    createGain: vi.fn(() => ({
      gain: { value: 1 },
      connect: vi.fn(),
      disconnect: vi.fn()
    })),
    close: vi.fn().mockResolvedValue(undefined)
  };

  const scheduledFrames: FrameRequestCallback[] = [];
  let nextFrameId = 0;

  vi.stubGlobal(
    "AudioContext",
    vi.fn(function () {
      return mockAudioContext;
    })
  );

  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn((callback: FrameRequestCallback) => {
      scheduledFrames.push(callback);
      return ++nextFrameId;
    })
  );

  vi.stubGlobal("cancelAnimationFrame", vi.fn());

  const originalMediaDevices = navigator.mediaDevices;

  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: getUserMediaMock
    }
  });

  try {
    render(<App />);

    const socket = MockWebSocket.instances[0];

    act(() => {
      socket.open();
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Start Streaming"
      })
    );

    expect(socket.send).toHaveBeenCalledTimes(1);

    expect(socket.send).toHaveBeenCalledWith(
      JSON.stringify({
        type: "start_streaming"
      })
    );

    expect(
      screen.getByText("Starting", { exact: true })
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Start Microphone"
      })
    );

    await waitFor(() => {
      expect(
        screen.getByText("Active", { exact: true })
      ).toBeInTheDocument();
    });

    const runNextFrame = async (timestamp: number) => {
      const frame = scheduledFrames.shift();

      expect(frame).toBeDefined();

      await act(async () => {
        frame?.(timestamp);
      });
    };

    await runNextFrame(16);
    await runNextFrame(32);
    await runNextFrame(48);

    expect(
      screen.getByText("Voice Activity: Speech Detected")
    ).toBeInTheDocument();

    expect(socket.send).toHaveBeenCalledTimes(1);

    expect(
      screen.getByText("Starting", { exact: true })
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: "Interrupt"
      })
    ).toBeDisabled();

    act(() => {
      socket.receive({
        type: "generation_started",
        generation_id: 31
      });
    });

    expect(socket.send).toHaveBeenCalledTimes(2);

    expect(socket.send).toHaveBeenLastCalledWith(
      JSON.stringify({
        type: "interrupt"
      })
    );

    expect(
      screen.getByText("Interrupting", { exact: true })
    ).toBeInTheDocument();

    expect(
      screen.getByText("None", { exact: true })
    ).toBeInTheDocument();

    act(() => {
      socket.receive({
        type: "ai_chunk",
        generation_id: 31,
        content: "Response that must be rejected"
      });
    });

    expect(
      screen.queryByText("Response that must be rejected")
    ).not.toBeInTheDocument();

    expect(
      screen.getByText("0 / 5")
    ).toBeInTheDocument();

    act(() => {
      socket.receive({
        type: "interruption_acknowledged"
      });
    });

    expect(
      screen.getByText("Interrupted", { exact: true })
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: "Start Streaming"
      })
    ).toBeEnabled();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Start Streaming"
      })
    );

    expect(socket.send).toHaveBeenCalledTimes(3);

    expect(socket.send).toHaveBeenLastCalledWith(
      JSON.stringify({
        type: "start_streaming"
      })
    );

    act(() => {
      socket.receive({
        type: "generation_started",
        generation_id: 32
      });
    });

    expect(
      screen.getByText("Streaming", { exact: true })
    ).toBeInTheDocument();

    expect(
      screen.getByText("32", { exact: true })
    ).toBeInTheDocument();

    expect(socket.send).toHaveBeenCalledTimes(3);

    act(() => {
      socket.receive({
        type: "ai_chunk",
        generation_id: 32,
        content: "Fresh generation response"
      });
    });

    expect(
      screen.getByText("Fresh generation response", { exact: true })
    ).toBeInTheDocument();

    expect(
      screen.getByText("1 / 5")
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Stop Microphone"
      })
    );

    expect(mockTrack.stop).toHaveBeenCalledTimes(1);
  } finally {
    cleanup();

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: originalMediaDevices
    });
  }
});

it("stops local audio immediately when streaming is interrupted", () => {
  const stopSpy = vi.spyOn(AudioPlaybackController.prototype, "stop");

  try {
    render(<App />);

    const socket = MockWebSocket.instances[0];

    act(() => {
      socket.open();
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Start Streaming"
      })
    );

    act(() => {
      socket.receive({
        type: "generation_started",
        generation_id: 41
      });
    });

    expect(
      screen.getByText("Streaming", { exact: true })
    ).toBeInTheDocument();

    expect(stopSpy).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Interrupt"
      })
    );

    expect(stopSpy).toHaveBeenCalledTimes(1);

    expect(socket.send).toHaveBeenLastCalledWith(
      JSON.stringify({
        type: "interrupt"
      })
    );

    expect(
      screen.getByText("Interrupting", { exact: true })
    ).toBeInTheDocument();

    expect(
      screen.getByText("None", { exact: true })
    ).toBeInTheDocument();
  } finally {
    stopSpy.mockRestore();
  }
});

it("stops local playback before sending the interruption command", () => {
  const events: string[] = [];

  const stopSpy = vi
    .spyOn(AudioPlaybackController.prototype, "stop")
    .mockImplementation(() => {
      events.push("playback-stopped");
    });

  try {
    render(<App />);

    const socket = MockWebSocket.instances[0];

    act(() => {
      socket.open();
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Start Streaming"
      })
    );

    act(() => {
      socket.receive({
        type: "generation_started",
        generation_id: 42
      });
    });

    const originalSend = socket.send;

    socket.send = vi.fn((data: string) => {
      events.push("websocket-send");
      originalSend(data);
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Interrupt"
      })
    );

    expect(events).toEqual([
      "playback-stopped",
      "websocket-send"
    ]);

    expect(socket.send).toHaveBeenCalledWith(
      JSON.stringify({
        type: "interrupt"
      })
    );

    expect(
      screen.getByText("Interrupting", { exact: true })
    ).toBeInTheDocument();
  } finally {
    stopSpy.mockRestore();
  }
});

it("does not stop playback again when interruption is acknowledged", () => {
  const stopSpy = vi.spyOn(
    AudioPlaybackController.prototype,
    "stop"
  );

  try {
    render(<App />);

    const socket = MockWebSocket.instances[0];

    act(() => {
      socket.open();
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Start Streaming"
      })
    );

    act(() => {
      socket.receive({
        type: "generation_started",
        generation_id: 43
      });
    });

    expect(
      screen.getByText("Streaming", { exact: true })
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Interrupt"
      })
    );

    expect(stopSpy).toHaveBeenCalledTimes(1);

    expect(
      screen.getByText("Interrupting", { exact: true })
    ).toBeInTheDocument();

    act(() => {
      socket.receive({
        type: "interruption_acknowledged"
      });
    });

    expect(
      screen.getByText("Interrupted", { exact: true })
    ).toBeInTheDocument();

    expect(stopSpy).toHaveBeenCalledTimes(1);

    expect(
      screen.getByText("None", { exact: true })
    ).toBeInTheDocument();
  } finally {
    stopSpy.mockRestore();
  }
});

it("ignores a stale interruption acknowledgement after a new generation starts", () => {
  const stopSpy = vi.spyOn(
    AudioPlaybackController.prototype,
    "stop"
  );

  try {
    render(<App />);

    const socket = MockWebSocket.instances[0];

    act(() => {
      socket.open();
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Start Streaming"
      })
    );

    act(() => {
      socket.receive({
        type: "generation_started",
        generation_id: 51
      });
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Interrupt"
      })
    );

    expect(stopSpy).toHaveBeenCalledTimes(1);

    act(() => {
      socket.receive({
        type: "interruption_acknowledged"
      });
    });

    expect(
      screen.getByText("Interrupted", { exact: true })
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Start Streaming"
      })
    );

    act(() => {
      socket.receive({
        type: "generation_started",
        generation_id: 52
      });
    });

    expect(
      screen.getByText("Streaming", { exact: true })
    ).toBeInTheDocument();

    expect(
      screen.getByText("52", { exact: true })
    ).toBeInTheDocument();

    act(() => {
      socket.receive({
        type: "interruption_acknowledged"
      });
    });

    expect(
      screen.getByText("Streaming", { exact: true })
    ).toBeInTheDocument();

    expect(
      screen.getByText("52", { exact: true })
    ).toBeInTheDocument();

    expect(stopSpy).toHaveBeenCalledTimes(1);

    act(() => {
      socket.receive({
        type: "ai_chunk",
        generation_id: 52,
        content: "New generation remains active"
      });
    });

    expect(
      screen.getByText("New generation remains active")
    ).toBeInTheDocument();

    expect(
      screen.getByText("1 / 5")
    ).toBeInTheDocument();
  } finally {
    stopSpy.mockRestore();
  }
});

it("rejects a WebSocket message with an invalid audio URL", () => {
  const consoleSpy = vi
    .spyOn(console, "error")
    .mockImplementation(() => {});

  try {
    render(<App />);

    const socket = MockWebSocket.instances[0];

    act(() => {
      socket.open();
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Start Streaming"
      })
    );

    act(() => {
      socket.receive({
        type: "generation_started",
        generation_id: 61
      });
    });

    expect(
      screen.getByText("Streaming", { exact: true })
    ).toBeInTheDocument();

    act(() => {
      socket.receive({
        type: "audio_response",
        generation_id: 61,
        audio_url: 123
      });
    });

    expect(consoleSpy).toHaveBeenCalledWith(
      "Received an invalid audio URL."
    );

    expect(
      screen.getByText("Streaming", { exact: true })
    ).toBeInTheDocument();

    expect(
      screen.getByText("61", { exact: true })
    ).toBeInTheDocument();
  } finally {
    consoleSpy.mockRestore();
  }
});

it("ignores audio from an obsolete generation", () => {
  const playSpy = vi.spyOn(
    AudioPlaybackController.prototype,
    "play"
  );

  try {
    render(<App />);

    const socket = MockWebSocket.instances[0];

    act(() => {
      socket.open();
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Start Streaming"
      })
    );

    act(() => {
      socket.receive({
        type: "generation_started",
        generation_id: 71
      });
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Interrupt"
      })
    );

    act(() => {
      socket.receive({
        type: "audio_response",
        generation_id: 71,
        audio_url: "/audio/obsolete.wav"
      });
    });

    expect(playSpy).not.toHaveBeenCalled();

    expect(
      screen.getByText("Interrupting", { exact: true })
    ).toBeInTheDocument();

    expect(
      screen.getByText("None", { exact: true })
    ).toBeInTheDocument();
  } finally {
    playSpy.mockRestore();
  }
});

it("ignores audio from an older generation while a new generation is streaming", () => {
  const playSpy = vi.spyOn(
    AudioPlaybackController.prototype,
    "play"
  );

  try {
    render(<App />);

    const socket = MockWebSocket.instances[0];

    act(() => {
      socket.open();
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Start Streaming"
      })
    );

    act(() => {
      socket.receive({
        type: "generation_started",
        generation_id: 81
      });
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Interrupt"
      })
    );

    act(() => {
      socket.receive({
        type: "interruption_acknowledged",
        generation_id: 82
      });
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Start Streaming"
      })
    );

    act(() => {
      socket.receive({
        type: "generation_started",
        generation_id: 83
      });
    });

    expect(
      screen.getByText("Streaming", { exact: true })
    ).toBeInTheDocument();

    act(() => {
      socket.receive({
        type: "audio_response",
        generation_id: 81,
        audio_url: "/audio/old.wav"
      });
    });

    expect(playSpy).not.toHaveBeenCalled();

    expect(
      screen.getByText("83", { exact: true })
    ).toBeInTheDocument();

    expect(
      screen.getByText("Streaming", { exact: true })
    ).toBeInTheDocument();
  } finally {
    playSpy.mockRestore();
  }
});

it("plays audio belonging to the active generation", async () => {
  const playSpy = vi
    .spyOn(AudioPlaybackController.prototype, "play")
    .mockResolvedValue(undefined);

  try {
    render(<App />);

    const socket = MockWebSocket.instances[0];

    act(() => {
      socket.open();
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Start Streaming"
      })
    );

    act(() => {
      socket.receive({
        type: "generation_started",
        generation_id: 91
      });
    });

    expect(
      screen.getByText("Streaming", { exact: true })
    ).toBeInTheDocument();

    act(() => {
      socket.receive({
        type: "audio_response",
        generation_id: 91,
        audio_url: "/audio/response.wav"
      });
    });

    await waitFor(() => {
      expect(playSpy).toHaveBeenCalledTimes(1);
    });

    const audio = playSpy.mock.calls[0][0];

    expect(audio).toBeInstanceOf(HTMLAudioElement);

    expect(audio.getAttribute("src")).toBe(
      "/audio/response.wav"
    );

    expect(
      screen.getByText("Streaming", { exact: true })
    ).toBeInTheDocument();

    expect(
      screen.getByText("91", { exact: true })
    ).toBeInTheDocument();
  } finally {
    playSpy.mockRestore();
  }
});
