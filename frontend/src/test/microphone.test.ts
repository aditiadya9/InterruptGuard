import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MicrophoneController } from "../audio/microphone";

describe("MicrophoneController", () => {
  let controller: MicrophoneController;

  let mockTrack: {
    readyState: MediaStreamTrackState;
    stop: ReturnType<typeof vi.fn>;
  };

  let mockStream: MediaStream;
  let getUserMediaMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    controller = new MicrophoneController();

    mockTrack = {
      readyState: "live",
      stop: vi.fn(() => {
        mockTrack.readyState = "ended";
      })
    };

    mockStream = {
      getTracks: vi.fn(() => [mockTrack]),
      getAudioTracks: vi.fn(() => [mockTrack])
    } as unknown as MediaStream;

    getUserMediaMock = vi.fn().mockResolvedValue(mockStream);

    vi.stubGlobal("navigator", {
      mediaDevices: {
        getUserMedia: getUserMediaMock
      }
    });
  });

  afterEach(() => {
    controller.stop();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("starts the microphone with echo cancellation and audio processing enabled", async () => {
    const stream = await controller.start();

    expect(getUserMediaMock).toHaveBeenCalledExactlyOnceWith({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      },
      video: false
    });

    expect(stream).toBe(mockStream);
    expect(controller.isActive()).toBe(true);
  });

  it("reuses the existing microphone stream", async () => {
    const firstStream = await controller.start();
    const secondStream = await controller.start();

    expect(firstStream).toBe(secondStream);
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
  });

  it("stops the microphone and clears its active state", async () => {
    await controller.start();

    controller.stop();

    expect(mockTrack.stop).toHaveBeenCalledTimes(1);
    expect(controller.isActive()).toBe(false);
  });

  it("allows the microphone to restart after stopping", async () => {
    await controller.start();

    controller.stop();

    mockTrack.readyState = "live";

    await controller.start();

    expect(getUserMediaMock).toHaveBeenCalledTimes(2);
    expect(controller.isActive()).toBe(true);
  });

  it("remains inactive before microphone startup", () => {
    expect(controller.isActive()).toBe(false);

    controller.stop();

    expect(mockTrack.stop).not.toHaveBeenCalled();
  });

  it("remains inactive when microphone permission is denied", async () => {
    getUserMediaMock.mockRejectedValueOnce(
      new Error("Permission denied")
    );

    await expect(controller.start()).rejects.toThrow(
      "Permission denied"
    );

    expect(controller.isActive()).toBe(false);
    expect(mockTrack.stop).not.toHaveBeenCalled();
  });

  it("detects when the microphone track has ended externally", async () => {
    await controller.start();

    mockTrack.readyState = "ended";

    expect(controller.isActive()).toBe(false);
  });

  it("stops a microphone stream returned after cancellation", async () => {
    let resolvePermission!: (stream: MediaStream) => void;

    const pendingPermission = new Promise<MediaStream>((resolve) => {
      resolvePermission = resolve;
    });

    getUserMediaMock.mockReturnValueOnce(pendingPermission);

    const startPromise = controller.start();

    expect(getUserMediaMock).toHaveBeenCalledTimes(1);

    controller.stop();

    resolvePermission(mockStream);

    await expect(startPromise).rejects.toThrow(
      "Microphone request was cancelled."
    );

    expect(mockTrack.stop).toHaveBeenCalledTimes(1);
    expect(controller.isActive()).toBe(false);
  });
});
