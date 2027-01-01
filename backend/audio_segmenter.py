import numpy as np


class AudioSegmenter:
    def __init__(
        self,
        sample_rate=16000,
        silence_seconds=0.65,
        minimum_speech_seconds=0.35,
        maximum_segment_seconds=8,
        energy_threshold=500
    ):
        self.sample_rate = sample_rate
        self.silence_limit = int(sample_rate * silence_seconds)
        self.minimum_samples = int(sample_rate * minimum_speech_seconds)
        self.maximum_samples = int(sample_rate * maximum_segment_seconds)
        self.energy_threshold = energy_threshold
        self.buffer = []
        self.speech_samples = 0
        self.silence_samples = 0
        self.speaking = False

    def process(self, frame):
        samples = np.frombuffer(frame, dtype="<i2")

        if samples.size == 0:
            return None

        energy = np.sqrt(np.mean(samples.astype(np.float32) ** 2))
        is_speech = energy >= self.energy_threshold

        if is_speech:
            self.speaking = True
            self.silence_samples = 0

        if not self.speaking:
            return None

        self.buffer.append(frame)
        self.speech_samples += samples.size

        if is_speech:
            self.silence_samples = 0
        else:
            self.silence_samples += samples.size

        if (
            self.silence_samples >= self.silence_limit
            or self.speech_samples >= self.maximum_samples
        ):
            segment = b"".join(self.buffer)
            valid = self.speech_samples - self.silence_samples >= self.minimum_samples
            self.reset()
            return segment if valid else None

        return None

    def reset(self):
        self.buffer.clear()
        self.speech_samples = 0
        self.silence_samples = 0
        self.speaking = False
