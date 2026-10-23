import asyncio
import pytest
from streaming import simulated_response_stream

@pytest.mark.asyncio
async def test_simulated_response_stream_produces_ordered_chunks():
    received_chunks = []

    async for chunk in simulated_response_stream():
        received_chunks.append(chunk)

    assert received_chunks == [
        "Hello!",
        " This is",
        " a simulated",
        " streaming",
        " AI response."
    ]

    assert "".join(received_chunks) == (
        "Hello! This is a simulated streaming AI response."
    )

@pytest.mark.asyncio
async def test_stream_ai_response_delivers_all_chunks():
    from interruption import InterruptionController
    from streaming import stream_ai_response

    controller = InterruptionController()

    class RecordingSender:
        def __init__(self):
            self.messages = []

        async def send_if_generation_current(
            self,
            generation_id,
            payload
        ):
            self.messages.append(payload)
            return True

    sender = RecordingSender()

    generation_id = await controller.start_generation()

    await stream_ai_response(
        controller,
        generation_id,
        sender
    )

    assert sender.messages == [
        {
            "type": "ai_chunk",
            "generation_id": generation_id,
            "content": "Hello!"
        },
        {
            "type": "ai_chunk",
            "generation_id": generation_id,
            "content": " This is"
        },
        {
            "type": "ai_chunk",
            "generation_id": generation_id,
            "content": " a simulated"
        },
        {
            "type": "ai_chunk",
            "generation_id": generation_id,
            "content": " streaming"
        },
        {
            "type": "ai_chunk",
            "generation_id": generation_id,
            "content": " AI response."
        }
    ]

@pytest.mark.asyncio
async def test_stream_stops_after_generation_is_interrupted():
    from interruption import InterruptionController
    from streaming import stream_ai_response

    controller = InterruptionController()

    first_chunk_sent = asyncio.Event()
    allow_first_send_to_finish = asyncio.Event()

    class ControlledSender:
        def __init__(self):
            self.messages = []

        async def send_if_generation_current(
            self,
            generation_id,
            payload
        ):
            if not await controller.is_valid(generation_id):
                return False

            self.messages.append(payload)

            if len(self.messages) == 1:
                first_chunk_sent.set()
                await allow_first_send_to_finish.wait()

            return True

    sender = ControlledSender()

    generation_id = await controller.start_generation()

    worker = asyncio.create_task(
        stream_ai_response(
            controller,
            generation_id,
            sender
        )
    )

    try:
        await asyncio.wait_for(
            first_chunk_sent.wait(),
            timeout=2
        )

        assert len(sender.messages) == 1

        assert sender.messages[0] == {
            "type": "ai_chunk",
            "generation_id": generation_id,
            "content": "Hello!"
        }

        await controller.interrupt()

        assert await controller.is_valid(generation_id) is False

    finally:
        allow_first_send_to_finish.set()

        await asyncio.wait_for(
            worker,
            timeout=2
        )

    assert len(sender.messages) == 1
