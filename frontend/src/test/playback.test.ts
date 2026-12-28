import { describe, expect, it, vi } from "vitest";
import { AudioPlaybackController } from "../audio/playback";

describe("AudioPlaybackController", () => {
  it("starts with no audio playing", () => {
    const controller = new AudioPlaybackController();

    expect(controller.isPlaying()).toBe(false);
  });

  it("allows stop to be called safely when no audio exists", () => {
    const controller = new AudioPlaybackController();

    expect(() => controller.stop()).not.toThrow();

    expect(controller.isPlaying()).toBe(false);
  });

  it("starts playback using the supplied audio element", async () => {
    const controller = new AudioPlaybackController();

    const playMock = vi.fn().mockResolvedValue(undefined);
    const pauseMock = vi.fn();

    const audio = {
      paused: false,
      currentTime: 0,
      play: playMock,
      pause: pauseMock
    } as unknown as HTMLAudioElement;

    await controller.play(audio);

    expect(playMock).toHaveBeenCalledTimes(1);
    expect(controller.isPlaying()).toBe(true);
  });

  it("stops active playback and resets its position", async () => {
    const controller = new AudioPlaybackController();

    let paused = false;

    const playMock = vi.fn().mockResolvedValue(undefined);

    const pauseMock = vi.fn(() => {
      paused = true;
    });

    const audio = {
      get paused() {
        return paused;
      },
      currentTime: 12.5,
      play: playMock,
      pause: pauseMock
    } as unknown as HTMLAudioElement;

    await controller.play(audio);

    expect(controller.isPlaying()).toBe(true);
    expect(playMock).toHaveBeenCalledTimes(1);

    controller.stop();

    expect(pauseMock).toHaveBeenCalledTimes(1);
    expect(audio.currentTime).toBe(0);
    expect(controller.isPlaying()).toBe(false);
  });

  it("stops audio even when its play promise is still pending", async () => {
    const controller = new AudioPlaybackController();

    let resolvePlayback!: () => void;

    const pendingPlayback = new Promise<void>((resolve) => {
      resolvePlayback = resolve;
    });

    let paused = false;

    const playMock = vi.fn(() => pendingPlayback);

    const pauseMock = vi.fn(() => {
      paused = true;
    });

    const audio = {
      get paused() {
        return paused;
      },
      currentTime: 4.5,
      play: playMock,
      pause: pauseMock
    } as unknown as HTMLAudioElement;

    const playbackPromise = controller.play(audio);

    expect(playMock).toHaveBeenCalledTimes(1);

    controller.stop();

    expect(pauseMock).toHaveBeenCalledTimes(1);
    expect(audio.currentTime).toBe(0);
    expect(controller.isPlaying()).toBe(false);

    resolvePlayback();

    await playbackPromise;

    expect(controller.isPlaying()).toBe(false);
    expect(pauseMock).toHaveBeenCalledTimes(1);
  });

  it("preserves newer playback when an older play request fails", async () => {
    const controller = new AudioPlaybackController();

    let rejectFirstPlayback!: (reason: Error) => void;

    const firstPlayback = new Promise<void>((_resolve, reject) => {
      rejectFirstPlayback = reject;
    });

    let firstPaused = false;
    let secondPaused = false;

    const firstAudio = {
      get paused() {
        return firstPaused;
      },
      currentTime: 8,
      play: vi.fn(() => firstPlayback),
      pause: vi.fn(() => {
        firstPaused = true;
      })
    } as unknown as HTMLAudioElement;

    const secondAudio = {
      get paused() {
        return secondPaused;
      },
      currentTime: 3,
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(() => {
        secondPaused = true;
      })
    } as unknown as HTMLAudioElement;

    const firstRequest = controller.play(firstAudio);

    await controller.play(secondAudio);

    expect(firstAudio.pause).toHaveBeenCalledTimes(1);
    expect(firstAudio.currentTime).toBe(0);
    expect(secondAudio.play).toHaveBeenCalledTimes(1);
    expect(controller.isPlaying()).toBe(true);

    rejectFirstPlayback(new Error("Old playback failed"));

    await expect(firstRequest).resolves.toBeUndefined();

    expect(controller.isPlaying()).toBe(true);
    expect(secondAudio.pause).not.toHaveBeenCalled();
    expect(secondAudio.currentTime).toBe(3);
  });

  it("stops previous audio before starting replacement playback", async () => {
    const controller = new AudioPlaybackController();

    const events: string[] = [];

    let firstPaused = false;
    let secondPaused = false;

    const firstAudio = {
      get paused() {
        return firstPaused;
      },
      currentTime: 7.5,
      play: vi.fn(async () => {
        events.push("first-play");
      }),
      pause: vi.fn(() => {
        events.push("first-pause");
        firstPaused = true;
      })
    } as unknown as HTMLAudioElement;

    const secondAudio = {
      get paused() {
        return secondPaused;
      },
      currentTime: 0,
      play: vi.fn(async () => {
        events.push("second-play");
      }),
      pause: vi.fn(() => {
        secondPaused = true;
      })
    } as unknown as HTMLAudioElement;

    await controller.play(firstAudio);

    expect(controller.isPlaying()).toBe(true);

    await controller.play(secondAudio);

    expect(events).toEqual([
      "first-play",
      "first-pause",
      "second-play"
    ]);

    expect(firstAudio.pause).toHaveBeenCalledTimes(1);
    expect(firstAudio.currentTime).toBe(0);

    expect(secondAudio.play).toHaveBeenCalledTimes(1);
    expect(secondAudio.pause).not.toHaveBeenCalled();

    expect(controller.isPlaying()).toBe(true);
  });

  it("does not reactivate an obsolete playback session after interruption", async () => {
    const controller = new AudioPlaybackController();

    let resolveFirstPlayback!: () => void;

    const firstPlayback = new Promise<void>((resolve) => {
      resolveFirstPlayback = resolve;
    });

    let firstPaused = false;
    let secondPaused = false;

    const firstAudio = {
      get paused() {
        return firstPaused;
      },
      currentTime: 6,
      play: vi.fn(() => firstPlayback),
      pause: vi.fn(() => {
        firstPaused = true;
      })
    } as unknown as HTMLAudioElement;

    const secondAudio = {
      get paused() {
        return secondPaused;
      },
      currentTime: 2,
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(() => {
        secondPaused = true;
      })
    } as unknown as HTMLAudioElement;

    const firstRequest = controller.play(firstAudio);

    controller.stop();

    await controller.play(secondAudio);

    expect(controller.isPlaying()).toBe(true);

    resolveFirstPlayback();

    await firstRequest;

    expect(firstAudio.pause).toHaveBeenCalledTimes(1);
    expect(firstAudio.currentTime).toBe(0);

    expect(secondAudio.pause).not.toHaveBeenCalled();
    expect(secondAudio.currentTime).toBe(2);

    expect(controller.isPlaying()).toBe(true);
  });

  it("preserves newer playback when an interrupted request rejects later", async () => {
    const controller = new AudioPlaybackController();

    let rejectFirstPlayback!: (reason: Error) => void;

    const firstPlayback = new Promise<void>((_resolve, reject) => {
      rejectFirstPlayback = reject;
    });

    let firstPaused = false;
    let secondPaused = false;

    const firstAudio = {
      get paused() {
        return firstPaused;
      },
      currentTime: 5,
      play: vi.fn(() => firstPlayback),
      pause: vi.fn(() => {
        firstPaused = true;
      })
    } as unknown as HTMLAudioElement;

    const secondAudio = {
      get paused() {
        return secondPaused;
      },
      currentTime: 2,
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(() => {
        secondPaused = true;
      })
    } as unknown as HTMLAudioElement;

    const firstRequest = controller.play(firstAudio);

    controller.stop();

    expect(firstAudio.pause).toHaveBeenCalledTimes(1);
    expect(firstAudio.currentTime).toBe(0);
    expect(controller.isPlaying()).toBe(false);

    await controller.play(secondAudio);

    expect(controller.isPlaying()).toBe(true);

    rejectFirstPlayback(new Error("Interrupted playback rejected"));

    await expect(firstRequest).resolves.toBeUndefined();

    expect(secondAudio.pause).not.toHaveBeenCalled();
    expect(secondAudio.currentTime).toBe(2);
    expect(controller.isPlaying()).toBe(true);
  });

  it("ignores an obsolete playback rejection after a newer session starts", async () => {
    const controller = new AudioPlaybackController();

    let rejectFirstPlayback!: (reason: Error) => void;

    const firstPlayback = new Promise<void>((_resolve, reject) => {
      rejectFirstPlayback = reject;
    });

    let firstPaused = false;
    let secondPaused = false;

    const firstAudio = {
      get paused() {
        return firstPaused;
      },
      currentTime: 5,
      play: vi.fn(() => firstPlayback),
      pause: vi.fn(() => {
        firstPaused = true;
      })
    } as unknown as HTMLAudioElement;

    const secondAudio = {
      get paused() {
        return secondPaused;
      },
      currentTime: 2,
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(() => {
        secondPaused = true;
      })
    } as unknown as HTMLAudioElement;

    const firstRequest = controller.play(firstAudio);

    controller.stop();

    await controller.play(secondAudio);

    rejectFirstPlayback(new Error("Obsolete playback failure"));

    await expect(firstRequest).resolves.toBeUndefined();

    expect(firstAudio.pause).toHaveBeenCalledTimes(1);
    expect(firstAudio.currentTime).toBe(0);

    expect(secondAudio.pause).not.toHaveBeenCalled();
    expect(secondAudio.currentTime).toBe(2);

    expect(controller.isPlaying()).toBe(true);
  });

  it("propagates a genuine failure from the current playback session", async () => {
    const controller = new AudioPlaybackController();

    const playbackError = new Error("Current playback failed");

    const audio = {
      paused: true,
      currentTime: 0,
      play: vi.fn().mockRejectedValue(playbackError),
      pause: vi.fn()
    } as unknown as HTMLAudioElement;

    await expect(controller.play(audio)).rejects.toThrow(
      "Current playback failed"
    );

    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(audio.pause).not.toHaveBeenCalled();
    expect(controller.isPlaying()).toBe(false);
  });

  it("handles repeated stop calls without stopping audio more than once", async () => {
    const controller = new AudioPlaybackController();

    let paused = false;

    const audio = {
      get paused() {
        return paused;
      },
      currentTime: 9,
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(() => {
        paused = true;
      })
    } as unknown as HTMLAudioElement;

    await controller.play(audio);

    expect(controller.isPlaying()).toBe(true);

    controller.stop();
    controller.stop();
    controller.stop();

    expect(audio.pause).toHaveBeenCalledTimes(1);
    expect(audio.currentTime).toBe(0);
    expect(controller.isPlaying()).toBe(false);

    expect(() => controller.stop()).not.toThrow();

    expect(audio.pause).toHaveBeenCalledTimes(1);
  });

  it("starts a new playback session after the previous session is stopped", async () => {
    const controller = new AudioPlaybackController();

    let firstPaused = false;
    let secondPaused = false;

    const firstAudio = {
      get paused() {
        return firstPaused;
      },
      currentTime: 8,
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(() => {
        firstPaused = true;
      })
    } as unknown as HTMLAudioElement;

    const secondAudio = {
      get paused() {
        return secondPaused;
      },
      currentTime: 0,
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(() => {
        secondPaused = true;
      })
    } as unknown as HTMLAudioElement;

    await controller.play(firstAudio);

    expect(controller.isPlaying()).toBe(true);

    controller.stop();

    expect(firstAudio.pause).toHaveBeenCalledTimes(1);
    expect(firstAudio.currentTime).toBe(0);
    expect(controller.isPlaying()).toBe(false);

    await controller.play(secondAudio);

    expect(secondAudio.play).toHaveBeenCalledTimes(1);
    expect(secondAudio.pause).not.toHaveBeenCalled();
    expect(controller.isPlaying()).toBe(true);

    controller.stop();

    expect(secondAudio.pause).toHaveBeenCalledTimes(1);
    expect(secondAudio.currentTime).toBe(0);
    expect(controller.isPlaying()).toBe(false);

    expect(firstAudio.pause).toHaveBeenCalledTimes(1);
  });

  it("ignores a delayed ended event from an obsolete audio session", async () => {
    const controller = new AudioPlaybackController();

    let firstEndedHandler: (() => void) | undefined;

    const firstAudio = {
      paused: false,
      currentTime: 5,
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(),
      addEventListener: vi.fn(
        (event: string, listener: () => void) => {
          if (event === "ended") {
            firstEndedHandler = listener;
          }
        }
      ),
      removeEventListener: vi.fn()
    } as unknown as HTMLAudioElement;

    const secondAudio = {
      paused: false,
      currentTime: 2,
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    } as unknown as HTMLAudioElement;

    await controller.play(firstAudio);

    expect(controller.isPlaying()).toBe(true);
    expect(firstEndedHandler).toBeDefined();

    await controller.play(secondAudio);

    expect(firstAudio.pause).toHaveBeenCalledTimes(1);
    expect(secondAudio.play).toHaveBeenCalledTimes(1);
    expect(controller.isPlaying()).toBe(true);

    // Simulate an old ended event arriving after replacement.
    firstEndedHandler?.();

    expect(controller.isPlaying()).toBe(true);
    expect(secondAudio.pause).not.toHaveBeenCalled();
    expect(secondAudio.currentTime).toBe(2);
  });

  it("clears the active audio reference when playback ends naturally", async () => {
    const controller = new AudioPlaybackController();

    let endedHandler: (() => void) | undefined;

    const audio = {
      paused: false,
      currentTime: 10,
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(),
      addEventListener: vi.fn(
        (event: string, listener: () => void) => {
          if (event === "ended") {
            endedHandler = listener;
          }
        }
      )
    } as unknown as HTMLAudioElement;

    await controller.play(audio);

    expect(controller.isPlaying()).toBe(true);
    expect(endedHandler).toBeDefined();

    endedHandler?.();

    expect(controller.isPlaying()).toBe(false);
    expect(audio.pause).not.toHaveBeenCalled();
  });

});
