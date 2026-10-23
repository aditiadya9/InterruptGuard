import asyncio

class TaskManager:
    def __init__(self):
        self.active_task = None

    def start_task(self, coroutine):
        
        if self.active_task is not None:
            if not self.active_task.done():
                raise RuntimeError(
                    "An active task is already running."
                )

        self.active_task = asyncio.create_task(coroutine)

        print("TaskManager: New task started.")

        return self.active_task

    async def cancel_active_task(self):
        
        task = self.active_task

        if task is None:
            print("TaskManager: No active task to cancel.")
            return False

        if task.done():
            print("TaskManager: Task already finished.")
            return False

        print("TaskManager: Requesting cancellation...")

        task.cancel()

        try:
            await task

        except asyncio.CancelledError:
            print("TaskManager: Cancellation confirmed.")

        return task.cancelled()
