import asyncio
import pytest
from task_manager import TaskManager

@pytest.mark.asyncio
async def test_running_task_can_be_cancelled():
    manager = TaskManager()

    async def slow_operation():
        await asyncio.sleep(10)

    task = manager.start_task(slow_operation())

    await asyncio.sleep(0)

    cancelled = await manager.cancel_active_task()

    assert cancelled is True
    assert task.cancelled() is True

@pytest.mark.asyncio
async def test_cancelling_without_active_task():
    manager = TaskManager()

    cancelled = await manager.cancel_active_task()

    assert cancelled is False

@pytest.mark.asyncio
async def test_second_running_task_is_rejected():
    manager = TaskManager()

    async def slow_operation():
        await asyncio.sleep(10)

    first_task = manager.start_task(slow_operation())

    await asyncio.sleep(0)

    second_coroutine = slow_operation()

    try:
        with pytest.raises(RuntimeError):
            manager.start_task(second_coroutine)

    finally:
        
        second_coroutine.close()

        await manager.cancel_active_task()

    assert first_task.cancelled() is True
