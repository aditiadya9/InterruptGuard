import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { AudioLevelController } from "../audio/audioLevel";

describe("AudioLevelController", () => {
  let controller: AudioLevelController;

  let mockAnalyser: {
    fftSize: number;
    getFloatTimeDomainData: ReturnType<typeof vi.fn>;
  };

  let mockSource: {
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  };

  let mockAudioContext: {
    createMediaStreamSource: ReturnType<typeof vi.fn>;
    createAnalyser: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
  };

  let mockStream: MediaStream;

  beforeEach(() => {
    controller = new AudioLevelController();

    mockAnalyser = {
      fftSize: 2048,
      getFloatTimeDomainData: vi.fn()
    };

    mockSource = {
      connect: vi.fn(),
      disconnect: vi.fn()
    };

    mockAudioContext = {
      createMediaStreamSource: vi.fn(() => mockSource),
      createAnalyser: vi.fn(() => mockAnalyser),
      close: vi.fn().mockResolvedValue(undefined)
    };

    vi.stubGlobal(
      "AudioContext",
      vi.fn(function () {
        return mockAudioContext;
      })
    );

    mockStream = {} as MediaStream;
  });

  afterEach(() => {
    controller.stop();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("returns zero before audio analysis starts", () => {
    expect(controller.getLevel()).toBe(0);
  });

  it("connects the microphone stream to an analyser", () => {
    controller.start(mockStream);

    expect(mockAudioContext.createMediaStreamSource).toHaveBeenCalledWith(
      mockStream
    );

    expect(mockAudioContext.createAnalyser).toHaveBeenCalledTimes(1);
    expect(mockSource.connect).toHaveBeenCalledWith(mockAnalyser);
    expect(mockAnalyser.fftSize).toBe(2048);
  });

  it("returns zero when all audio samples are silent", () => {
    mockAnalyser.getFloatTimeDomainData.mockImplementation(
      (data: Float32Array) => {
        data.fill(0);
      }
    );

    controller.start(mockStream);

    expect(controller.getLevel()).toBe(0);
  });

  it("calculates the RMS level correctly", () => {
    mockAnalyser.getFloatTimeDomainData.mockImplementation(
      (data: Float32Array) => {
        data.fill(0.5);
      }
    );

    controller.start(mockStream);

    expect(controller.getLevel()).toBeCloseTo(0.5, 5);
  });

  it("limits the audio level to a maximum of one", () => {
    mockAnalyser.getFloatTimeDomainData.mockImplementation(
      (data: Float32Array) => {
        data.fill(2);
      }
    );

    controller.start(mockStream);

    expect(controller.getLevel()).toBe(1);
  });

  it("disconnects the source and closes the audio context when stopped", () => {
    controller.start(mockStream);

    controller.stop();

    expect(mockSource.disconnect).toHaveBeenCalledTimes(1);
    expect(mockAudioContext.close).toHaveBeenCalledTimes(1);
    expect(controller.getLevel()).toBe(0);
  });

  it("cleans up the previous analyser before restarting", () => {
    controller.start(mockStream);
    controller.start(mockStream);

    expect(mockSource.disconnect).toHaveBeenCalledTimes(1);
    expect(mockAudioContext.close).toHaveBeenCalledTimes(1);

    expect(mockAudioContext.createMediaStreamSource).toHaveBeenCalledTimes(2);
    expect(mockAudioContext.createAnalyser).toHaveBeenCalledTimes(2);
  });
});
