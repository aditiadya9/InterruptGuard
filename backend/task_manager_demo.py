import asyncio
from interruption import InterruptionController
from task_manager import TaskManager

async def simulated_ai_response(controller, generation_id):
    print(f"AI generation {generation_id} started.")

    try:
        await asyncio.sleep(5)

        await controller.publish_result(
            generation_id,
            "Completed AI response."
        )

    except asyncio.CancelledError:
        print(f"AI generation {generation_id} was cancelled.")
        raise

    finally:
        print(f"AI generation {generation_id} cleanup finished.")

async def main():
    controller = InterruptionController()

    manager = TaskManager()

    generation_1 = await controller.start_generation()

    manager.start_task(
        simulated_ai_response(controller, generation_1)
    )

    await asyncio.sleep(1)

    print("\nUSER INTERRUPTS!\n")

    await controller.interrupt()

    cancelled = await manager.cancel_active_task()

    print("\nCancellation confirmed:", cancelled)

    print("Accepted results:", controller.accepted_results)

if __name__ == "__main__":
    asyncio.run(main())
