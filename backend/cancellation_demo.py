
import asyncio

from interruption import InterruptionController


async def simulated_ai_response(controller, generation_id):
    print(f"AI generation {generation_id} started processing...")

    try:
        await asyncio.sleep(5)

        result = "This is the completed AI response."

        await controller.publish_result(
            generation_id,
            result
        )

    except asyncio.CancelledError:
        print(
            f"AI generation {generation_id} "
            "received a cancellation request."
        )

        raise

    finally:
        print(f"AI generation {generation_id} finished cleanup.")


async def main():
    controller = InterruptionController()

    generation_1 = await controller.start_generation()

    ai_task = asyncio.create_task(
        simulated_ai_response(controller, generation_1)
    )

    await asyncio.sleep(1)

    print("\nUSER INTERRUPTS!\n")

    await controller.interrupt()

    ai_task.cancel()

    try:
        await ai_task

    except asyncio.CancelledError:
        print("Main: AI task was cancelled successfully.")

    print("\nAccepted results:", controller.accepted_results)
    print("Task cancelled:", ai_task.cancelled())

    print("\nCancellation demonstration completed.")


if __name__ == "__main__":
    asyncio.run(main())
