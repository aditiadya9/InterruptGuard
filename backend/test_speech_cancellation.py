import asyncio

from speech import WindowsSpeechGenerator

async def main():
    generator = WindowsSpeechGenerator()

    initial_files = set(generator.output_dir.glob("*.wav"))

    long_text = (
        "InterruptGuard cancellation test. " * 100
    )

    task = asyncio.create_task(
        generator.synthesize(long_text, generation_id=99)
    )

    await asyncio.sleep(1)

    task.cancel()

    try:
        await task
    except asyncio.CancelledError:
        print("Speech generation cancelled successfully.")

    remaining_files = set(generator.output_dir.glob("*.wav"))

    new_files = remaining_files - initial_files

    print("New files remaining:", len(new_files))

    for file in new_files:
        print("Remaining file:", file.name)


if __name__ == "__main__":
    asyncio.run(main())
