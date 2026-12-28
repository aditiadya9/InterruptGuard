import { describe, expect, it, vi } from "vitest";
import { VoiceActivityDetector } from "../audio/voiceActivity";

describe("VoiceActivityDetector", () => {
  it("starts in the silence state", () => {
    const detector = new VoiceActivityDetector();

    expect(detector.getState()).toBe("silence");
    expect(detector.getThreshold()).toBe(0.05);
    expect(detector.getRequiredSpeechFrames()).toBe(3);
  });

  it("classifies audio below the threshold as silence", () => {
    const detector = new VoiceActivityDetector();

    expect(detector.update(0.01)).toBe("silence");
    expect(detector.update(0.049)).toBe("silence");
    expect(detector.getState()).toBe("silence");
  });

  it("rejects an isolated loud audio sample", () => {
    const detector = new VoiceActivityDetector();

    expect(detector.update(0.2)).toBe("silence");
    expect(detector.update(0.01)).toBe("silence");
    expect(detector.getState()).toBe("silence");
  });

  it("requires three consecutive qualifying samples to confirm speech", () => {
    const detector = new VoiceActivityDetector();

    expect(detector.update(0.1)).toBe("silence");
    expect(detector.update(0.12)).toBe("silence");
    expect(detector.update(0.15)).toBe("speech");

    expect(detector.getState()).toBe("speech");
  });

  it("accepts audio exactly at the threshold as a qualifying sample", () => {
    const detector = new VoiceActivityDetector();

    expect(detector.update(0.05)).toBe("silence");
    expect(detector.update(0.05)).toBe("silence");
    expect(detector.update(0.05)).toBe("speech");
  });

  it("resets the confirmation counter when audio falls below the threshold", () => {
    const detector = new VoiceActivityDetector();

    expect(detector.update(0.1)).toBe("silence");
    expect(detector.update(0.12)).toBe("silence");

    expect(detector.update(0.01)).toBe("silence");

    expect(detector.update(0.1)).toBe("silence");
    expect(detector.update(0.12)).toBe("silence");
    expect(detector.update(0.15)).toBe("speech");
  });

  it("supports a custom detection threshold", () => {
    const detector = new VoiceActivityDetector(0.1);

    expect(detector.getThreshold()).toBe(0.1);

    expect(detector.update(0.08)).toBe("silence");
    expect(detector.update(0.1)).toBe("silence");
    expect(detector.update(0.12)).toBe("silence");
    expect(detector.update(0.15)).toBe("speech");
  });

  it("supports a custom speech confirmation requirement", () => {
    const detector = new VoiceActivityDetector(0.05, 2);

    expect(detector.getRequiredSpeechFrames()).toBe(2);

    expect(detector.update(0.1)).toBe("silence");
    expect(detector.update(0.12)).toBe("speech");
  });

  it("supports immediate confirmation when configured for one frame", () => {
    const detector = new VoiceActivityDetector(0.05, 1);

    expect(detector.update(0.1)).toBe("speech");
  });

  it("remains in the speech state while qualifying audio continues", () => {
    const detector = new VoiceActivityDetector();

    detector.update(0.1);
    detector.update(0.12);
    detector.update(0.15);

    expect(detector.getState()).toBe("speech");

    expect(detector.update(0.2)).toBe("speech");
    expect(detector.update(0.3)).toBe("speech");
  });

  it("returns to silence when audio falls below the threshold", () => {
    const detector = new VoiceActivityDetector();

    detector.update(0.1);
    detector.update(0.12);
    detector.update(0.15);

    expect(detector.getState()).toBe("speech");

    expect(detector.update(0.01)).toBe("silence");
    expect(detector.getState()).toBe("silence");
  });

  it("resets its state and confirmation counter", () => {
    const detector = new VoiceActivityDetector();

    detector.update(0.1);
    detector.update(0.12);

    detector.reset();

    expect(detector.getState()).toBe("silence");

    expect(detector.update(0.1)).toBe("silence");
    expect(detector.update(0.12)).toBe("silence");
    expect(detector.update(0.15)).toBe("speech");
  });

  it("rejects invalid threshold values", () => {
    expect(() => new VoiceActivityDetector(-0.1)).toThrow();
    expect(() => new VoiceActivityDetector(1.1)).toThrow();
    expect(() => new VoiceActivityDetector(Number.NaN)).toThrow();
    expect(() => new VoiceActivityDetector(Number.POSITIVE_INFINITY)).toThrow();
  });

  it("rejects invalid speech confirmation requirements", () => {
    expect(() => new VoiceActivityDetector(0.05, 0)).toThrow();
    expect(() => new VoiceActivityDetector(0.05, -1)).toThrow();
    expect(() => new VoiceActivityDetector(0.05, 1.5)).toThrow();
    expect(() => new VoiceActivityDetector(0.05, Number.NaN)).toThrow();
    expect(() => new VoiceActivityDetector(0.05, Number.POSITIVE_INFINITY)).toThrow();
  });

  it("rejects invalid audio levels", () => {
    const detector = new VoiceActivityDetector();

    expect(() => detector.update(-0.1)).toThrow();
    expect(() => detector.update(1.1)).toThrow();
    expect(() => detector.update(Number.NaN)).toThrow();
    expect(() => detector.update(Number.POSITIVE_INFINITY)).toThrow();
  });

  it("accepts valid minimum and maximum audio levels", () => {
    const detector = new VoiceActivityDetector();

    expect(detector.update(0)).toBe("silence");

    expect(detector.update(1)).toBe("silence");
    expect(detector.update(1)).toBe("silence");
    expect(detector.update(1)).toBe("speech");
  });

  it("does not report speech start before confirmation", () => {
    const detector = new VoiceActivityDetector();

    expect(detector.hasSpeechStarted()).toBe(false);

    detector.update(0.1);
    expect(detector.hasSpeechStarted()).toBe(false);

    detector.update(0.12);
    expect(detector.hasSpeechStarted()).toBe(false);
  });

  it("reports speech start when the required number of frames is reached", () => {
    const detector = new VoiceActivityDetector();

    detector.update(0.1);
    detector.update(0.12);

    expect(detector.update(0.15)).toBe("speech");
    expect(detector.hasSpeechStarted()).toBe(true);
  });

  it("reports speech start only once while speech continues", () => {
    const detector = new VoiceActivityDetector();

    detector.update(0.1);
    detector.update(0.12);
    detector.update(0.15);

    expect(detector.hasSpeechStarted()).toBe(true);

    expect(detector.update(0.2)).toBe("speech");
    expect(detector.hasSpeechStarted()).toBe(false);

    expect(detector.update(0.25)).toBe("speech");
    expect(detector.hasSpeechStarted()).toBe(false);
  });

  it("detects a new speech start after returning to silence", () => {
    const detector = new VoiceActivityDetector();

    detector.update(0.1);
    detector.update(0.12);
    detector.update(0.15);

    expect(detector.hasSpeechStarted()).toBe(true);

    expect(detector.update(0.01)).toBe("silence");
    expect(detector.hasSpeechStarted()).toBe(false);

    detector.update(0.1);
    detector.update(0.12);

    expect(detector.hasSpeechStarted()).toBe(false);

    expect(detector.update(0.15)).toBe("speech");
    expect(detector.hasSpeechStarted()).toBe(true);
  });

  it("clears speech-start detection when reset is called", () => {
    const detector = new VoiceActivityDetector();

    detector.update(0.1);
    detector.update(0.12);
    detector.update(0.15);

    expect(detector.hasSpeechStarted()).toBe(true);

    detector.reset();

    expect(detector.getState()).toBe("silence");
    expect(detector.hasSpeechStarted()).toBe(false);

    detector.update(0.1);
    expect(detector.hasSpeechStarted()).toBe(false);
  });

  it("enters calibration mode when requested", () => {
    const detector = new VoiceActivityDetector();

    detector.startCalibration(300);

    expect(detector.isCalibrating()).toBe(true);
    expect(detector.getState()).toBe("silence");
  });

  it("does not detect speech during calibration", () => {
    vi.spyOn(performance, "now").mockReturnValue(1000);

    const detector = new VoiceActivityDetector();

    detector.startCalibration(300);

    expect(detector.update(0.2)).toBe("silence");
    expect(detector.hasSpeechStarted()).toBe(false);
    expect(detector.isCalibrating()).toBe(true);

    vi.restoreAllMocks();
  });

  it("rejects invalid calibration durations", () => {
    const detector = new VoiceActivityDetector();

    expect(() => detector.startCalibration(0)).toThrow();
    expect(() => detector.startCalibration(-100)).toThrow();
    expect(() => detector.startCalibration(Number.NaN)).toThrow();
  });

  it("clears calibration when reset is called", () => {
    const detector = new VoiceActivityDetector();

    detector.startCalibration(300);
    detector.reset();

    expect(detector.isCalibrating()).toBe(false);
  });

  it("does not raise the threshold while detecting sustained speech", () => {
    const detector = new VoiceActivityDetector();

    detector.update(0.06);
    detector.update(0.06);
    detector.update(0.06);

    expect(detector.getState()).toBe("speech");
    expect(detector.getThreshold()).toBe(0.05);
  });

  it("detects strong speech during calibration", () => {
    const detector = new VoiceActivityDetector();

    detector.startCalibration(300);

    detector.update(0.2);
    detector.update(0.2);
    detector.update(0.2);

    expect(detector.getState()).toBe("speech");
    expect(detector.hasSpeechStarted()).toBe(true);
  });

  it("rejects an isolated loud sample during calibration", () => {
    const detector = new VoiceActivityDetector();

    detector.startCalibration(300);

    detector.update(0.2);
    detector.update(0.05);
    detector.update(0.2);

    expect(detector.getState()).toBe("silence");
    expect(detector.hasSpeechStarted()).toBe(false);
  });

});
