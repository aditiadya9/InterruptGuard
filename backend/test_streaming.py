import asyncio
import pytest
from streaming import simulated_response_stream

@pytest.fixture(autouse=True)
def disable_speech_generation(monkeypatch):
    import main
    monkeypatch.setattr(main, "get_speech_generator", lambda: None)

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
        },
        {
            "type": "stream_complete",
            "generation_id": generation_id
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

@pytest.mark.asyncio
async def test_stream_rejects_chunk_interrupted_before_outbound_send():
    from interruption import InterruptionController
    from outbound import OutboundMessageSender
    from streaming import stream_ai_response

    controller = InterruptionController()

    class RecordingWebSocket:
        def __init__(self):
            self.messages = []

        async def send_json(self, payload):
            self.messages.append(payload)

    websocket = RecordingWebSocket()
    sender = OutboundMessageSender(websocket, controller)

    generation_id = await controller.start_generation()

    send_attempt_started = asyncio.Event()
    allow_send_attempt = asyncio.Event()

    original_send = sender.send_if_generation_current

    async def delayed_send(target_generation_id, payload):
        send_attempt_started.set()

        await allow_send_attempt.wait()

        return await original_send(
            target_generation_id,
            payload
        )

    sender.send_if_generation_current = delayed_send

    worker = asyncio.create_task(
        stream_ai_response(
            controller,
            generation_id,
            sender
        )
    )

    try:
        await asyncio.wait_for(
            send_attempt_started.wait(),
            timeout=2
        )

        assert websocket.messages == []

        await controller.interrupt()

        assert await controller.is_valid(generation_id) is False

    finally:
        allow_send_attempt.set()

        await asyncio.wait_for(
            worker,
            timeout=2
        )

    assert websocket.messages == []

@pytest.mark.asyncio
async def test_stream_preserves_chunk_order_without_duplicates():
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
            if not await controller.is_valid(generation_id):
                return False

            self.messages.append(payload)

            return True

    sender = RecordingSender()

    generation_id = await controller.start_generation()

    await stream_ai_response(
        controller,
        generation_id,
        sender
    )

    expected_chunks = [
        "Hello!",
        " This is",
        " a simulated",
        " streaming",
        " AI response."
    ]

    actual_chunks = [
        message["content"]
        for message in sender.messages
        if message["type"] == "ai_chunk"
    ]

    assert actual_chunks == expected_chunks

    assert len(actual_chunks) == len(expected_chunks)

    assert "".join(actual_chunks) == (
        "Hello! This is a simulated streaming AI response."
    )

    assert all(
        message["type"] == "ai_chunk"
        for message in sender.messages[:-1]
    )

    assert sender.messages[-1] == {
        "type": "stream_complete",
        "generation_id": generation_id
    }

    assert len(sender.messages) == 6

    assert all(
        message["generation_id"] == generation_id
        for message in sender.messages
    )


@pytest.mark.asyncio
async def test_successful_stream_sends_completion_after_final_chunk():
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
            if not await controller.is_valid(generation_id):
                return False

            self.messages.append(payload)
            return True

    sender = RecordingSender()

    generation_id = await controller.start_generation()

    await stream_ai_response(
        controller,
        generation_id,
        sender
    )

    assert len(sender.messages) == 6

    assert [
        message["type"]
        for message in sender.messages
    ] == [
        "ai_chunk",
        "ai_chunk",
        "ai_chunk",
        "ai_chunk",
        "ai_chunk",
        "stream_complete"
    ]

    assert sender.messages[-1] == {
        "type": "stream_complete",
        "generation_id": generation_id
    }

def test_websocket_streaming_sends_completion_after_all_chunks():
    from fastapi.testclient import TestClient
    from main import app

    expected_chunks = [
        "Hello!",
        " This is",
        " a simulated",
        " streaming",
        " AI response."
    ]

    with TestClient(app) as client:
        with client.websocket_connect("/ws") as websocket:
            websocket.send_json({
                "type": "start_streaming"
            })

            started = websocket.receive_json()

            assert started["type"] == "generation_started"

            generation_id = started["generation_id"]

            received_chunks = []

            for _ in range(5):
                message = websocket.receive_json()

                assert message["type"] == "ai_chunk"
                assert message["generation_id"] == generation_id

                received_chunks.append(message["content"])

            assert received_chunks == expected_chunks

            completion = websocket.receive_json()

            assert completion == {
                "type": "stream_complete",
                "generation_id": generation_id
            }

@pytest.mark.asyncio
async def test_interrupted_stream_never_sends_completion():
    import asyncio
    from interruption import InterruptionController
    from streaming import stream_ai_response

    controller = InterruptionController()

    class RecordingSender:
        def __init__(self):
            self.messages = []
            self.first_chunk_sent = asyncio.Event()

        async def send_if_generation_current(
            self,
            generation_id,
            payload
        ):
            if not await controller.is_valid(generation_id):
                return False

            self.messages.append(payload)

            if payload["type"] == "ai_chunk":
                self.first_chunk_sent.set()

            return True

    sender = RecordingSender()

    generation_id = await controller.start_generation()

    task = asyncio.create_task(
        stream_ai_response(
            controller,
            generation_id,
            sender
        )
    )

    try:
        await asyncio.wait_for(
            sender.first_chunk_sent.wait(),
            timeout=2
        )

        await controller.interrupt()

        await asyncio.wait_for(task, timeout=3)

        assert len(sender.messages) == 1

        assert sender.messages[0] == {
            "type": "ai_chunk",
            "generation_id": generation_id,
            "content": "Hello!"
        }

        assert not any(
            message["type"] == "stream_complete"
            for message in sender.messages
        )

    finally:
        if not task.done():
            task.cancel()
            await asyncio.gather(
                task,
                return_exceptions=True
            )

@pytest.mark.asyncio
async def test_stream_stops_when_outbound_sender_rejects_chunk():
    from interruption import InterruptionController
    from streaming import stream_ai_response

    controller = InterruptionController()

    class RejectingSender:
        def __init__(self):
            self.attempts = []

        async def send_if_generation_current(
            self,
            generation_id,
            payload
        ):
            self.attempts.append(payload)
            return False

    sender = RejectingSender()

    generation_id = await controller.start_generation()

    await stream_ai_response(
        controller,
        generation_id,
        sender
    )

    assert sender.attempts == [
        {
            "type": "ai_chunk",
            "generation_id": generation_id,
            "content": "Hello!"
        }
    ]

    assert not any(
        message["type"] == "stream_complete"
        for message in sender.attempts
    )

@pytest.mark.asyncio
async def test_stream_completion_respects_outbound_rejection():
    from interruption import InterruptionController
    from streaming import stream_ai_response

    controller = InterruptionController()

    class CompletionRejectingSender:
        def __init__(self):
            self.attempts = []
            self.delivered = []

        async def send_if_generation_current(
            self,
            generation_id,
            payload
        ):
            self.attempts.append(payload)

            if payload["type"] == "stream_complete":
                return False

            self.delivered.append(payload)
            return True

    sender = CompletionRejectingSender()

    generation_id = await controller.start_generation()

    await stream_ai_response(
        controller,
        generation_id,
        sender
    )

    assert len(sender.attempts) == 6

    assert len(sender.delivered) == 5

    assert [
        message["content"]
        for message in sender.delivered
    ] == [
        "Hello!",
        " This is",
        " a simulated",
        " streaming",
        " AI response."
    ]

    assert sender.attempts[-1] == {
        "type": "stream_complete",
        "generation_id": generation_id
    }

    assert not any(
        message["type"] == "stream_complete"
        for message in sender.delivered
    )

@pytest.mark.asyncio
async def test_stream_ai_response_sends_audio_before_completion():
    from interruption import InterruptionController
    from streaming import stream_ai_response

    controller = InterruptionController()

    class FakeSpeechGenerator:
        def __init__(self):
            self.received_text = None
            self.received_generation_id = None

        async def synthesize(self, text, generation_id):
            self.received_text = text
            self.received_generation_id = generation_id
            return "generation_1_test.wav"

    class RecordingSender:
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
            return True

    speech_generator = FakeSpeechGenerator()
    sender = RecordingSender()

    generation_id = await controller.start_generation()

    await stream_ai_response(
        controller,
        generation_id,
        sender,
        speech_generator=speech_generator
    )

    expected_text = (
        "Hello! This is a simulated streaming AI response."
    )

    assert speech_generator.received_text == expected_text

    assert speech_generator.received_generation_id == generation_id

    assert sender.messages[-2] == {
        "type": "audio_response",
        "generation_id": generation_id,
        "audio_url": (
            "http://127.0.0.1:8000/audio/generation_1_test.wav"
        )
    }

    assert sender.messages[-1] == {
        "type": "stream_complete",
        "generation_id": generation_id
    }


@pytest.mark.asyncio
async def test_interrupted_generation_does_not_deliver_audio():
    from interruption import InterruptionController
    from streaming import stream_ai_response

    controller = InterruptionController()

    synthesis_started = asyncio.Event()
    allow_synthesis_to_finish = asyncio.Event()

    class ControlledSpeechGenerator:
        async def synthesize(self, text, generation_id):
            synthesis_started.set()
            await allow_synthesis_to_finish.wait()
            return "obsolete_audio.wav"

    class RecordingSender:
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
            return True

    sender = RecordingSender()
    speech_generator = ControlledSpeechGenerator()

    generation_id = await controller.start_generation()

    worker = asyncio.create_task(
        stream_ai_response(
            controller,
            generation_id,
            sender,
            speech_generator=speech_generator
        )
    )

    try:
        await asyncio.wait_for(
            synthesis_started.wait(),
            timeout=5
        )

        # Interrupt while speech synthesis is still running.
        await controller.interrupt()

    finally:
        allow_synthesis_to_finish.set()

        await asyncio.wait_for(
            worker,
            timeout=5
        )

    assert not any(
        message["type"] == "audio_response"
        for message in sender.messages
    )

    assert not any(
        message["type"] == "stream_complete"
        for message in sender.messages
    )
