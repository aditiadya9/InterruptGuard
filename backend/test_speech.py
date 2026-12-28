import asyncio
from pathlib import Path

from speech import WindowsSpeechGenerator


async def main():
    generator = WindowsSpeechGenerator()

    filename = await generator.synthesize(
        "Hello! This is InterruptGuard testing its speech generation.",
        generation_id=1
    )

    audio_path = generator.output_dir / filename

    print("Generated filename:", filename)
    print("File exists:", audio_path.exists())
    print("File size:", audio_path.stat().st_size)
    print("Valid WAV header:", audio_path.read_bytes()[:4] == b"RIFF")


if __name__ == "__main__":
    asyncio.run(main())
