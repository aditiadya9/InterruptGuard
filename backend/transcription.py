import os
import sys
from pathlib import Path

root = Path(sys.prefix) / "Lib" / "site-packages" / "nvidia"

for package in ("cublas", "cudnn", "cuda_runtime", "cuda_nvrtc"):
    dll_directory = root / package / "bin"
    if dll_directory.exists():
        os.environ["PATH"] = str(dll_directory) + os.pathsep + os.environ["PATH"]

from faster_whisper import WhisperModel


class SpeechTranscriber:
    def __init__(self, model_size="base.en"):
        self.model_size = model_size
        self.model = None

    def load_model(self):
        if self.model is None:
            self.model = WhisperModel(
                self.model_size,
                device="cuda",
                compute_type="float16"
            )

    def transcribe(self, audio):
        self.load_model()

        segments, info = self.model.transcribe(
            audio,
            beam_size=1,
            vad_filter=True
        )

        text = " ".join(segment.text.strip() for segment in segments).strip()

        return {
            "text": text,
            "language": info.language,
            "duration": info.duration
        }
