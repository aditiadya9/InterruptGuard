import asyncio
import pytest
from interruption import InterruptionController
from outbound import OutboundMessageSender

class FakeWebSocket:
    
    def __init__(self):
        self.sent_messages = []

    async def send_json(self, payload):
        self.sent_messages.append(payload)

@pytest.mark.asyncio
async def test_obsolete_generation_message_is_rejected():

    controller = InterruptionController()
    websocket = FakeWebSocket()

    sender = OutboundMessageSender(
        websocket,
        controller
    )

    generation_id = await controller.start_generation()

    assert generation_id == 1

    new_generation_id = await controller.interrupt()

    assert new_generation_id == 2

    sent = await sender.send_if_generation_current(
        generation_id,
        {
            "type": "generation_completion",
            "generation_id": generation_id,
            "completed": True
        }
    )

    assert sent is False
    assert websocket.sent_messages == []

@pytest.mark.asyncio
async def test_current_generation_message_is_sent():

    controller = InterruptionController()
    websocket = FakeWebSocket()

    sender = OutboundMessageSender(
        websocket,
        controller
    )

    generation_id = await controller.start_generation()

    assert generation_id == 1

    payload = {
        "type": "generation_completion",
        "generation_id": generation_id,
        "completed": True
    }

    sent = await sender.send_if_generation_current(
        generation_id,
        payload
    )

    assert sent is True
    assert websocket.sent_messages == [payload]

@pytest.mark.asyncio
async def test_ordinary_message_is_sent():

    controller = InterruptionController()
    websocket = FakeWebSocket()

    sender = OutboundMessageSender(
        websocket,
        controller
    )

    payload = {
        "type": "message",
        "content": "Hello from InterruptGuard"
    }

    await sender.send_message(payload)

    assert websocket.sent_messages == [payload]

@pytest.mark.asyncio
async def test_interruption_waits_for_in_progress_outbound_delivery():
    controller = InterruptionController()

    send_started = asyncio.Event()
    allow_send_to_finish = asyncio.Event()

    class PausedWebSocket:
        def __init__(self):
            self.sent_messages = []

        async def send_json(self, payload):
            send_started.set()

            await allow_send_to_finish.wait()

            self.sent_messages.append(payload)

    websocket = PausedWebSocket()
    sender = OutboundMessageSender(websocket, controller)

    generation_id = await controller.start_generation()

    payload = {
        "type": "generation_completion",
        "generation_id": generation_id,
        "completed": True
    }

    send_task = asyncio.create_task(
        sender.send_if_generation_current(generation_id, payload)
    )

    await asyncio.wait_for(send_started.wait(), timeout=2)

    interrupt_task = asyncio.create_task(controller.interrupt())

    try:
        
        await asyncio.sleep(0)
        assert not interrupt_task.done()
        assert controller.generation_id == generation_id

    finally:
       
        allow_send_to_finish.set()

        await asyncio.gather(send_task, interrupt_task)

    assert send_task.result() is True
    assert websocket.sent_messages == [payload]
    assert interrupt_task.result() == 2

@pytest.mark.asyncio
async def test_interruption_wins_before_outbound_validation():
    controller = InterruptionController()
    websocket = FakeWebSocket()
    sender = OutboundMessageSender(websocket, controller)

    generation_id = await controller.start_generation()
    assert generation_id == 1

    payload = {
        "type": "generation_completion",
        "generation_id": generation_id,
        "completed": True
    }

    await controller.lock.acquire()

    try:
        
        interrupt_task = asyncio.create_task(
            controller.interrupt()
        )

        await asyncio.sleep(0)

        send_task = asyncio.create_task(
            sender.send_if_generation_current(
                generation_id,
                payload
            )
        )

        await asyncio.sleep(0)

    finally:
        
        controller.lock.release()

    new_generation_id, sent = await asyncio.wait_for(
        asyncio.gather(interrupt_task, send_task),
        timeout=2
    )

    assert new_generation_id == 2
    assert sent is False
    assert websocket.sent_messages == []

@pytest.mark.asyncio
async def test_send_and_mark_delivered_success():
    controller = InterruptionController()

    generation_id = await controller.start_generation()

    published = await controller.publish_result(
        generation_id,
        "Test AI response"
    )

    assert published is True
    assert not controller.delivery_events[generation_id].is_set()

    websocket = FakeWebSocket()

    sender = OutboundMessageSender(websocket, controller)

    payload = {
        "type": "ai_response",
        "generation_id": generation_id,
        "content": "Test AI response"
    }

    delivered = await sender.send_and_mark_delivered(
        generation_id,
        payload
    )

    assert delivered is True
    assert websocket.sent_messages == [payload]
    assert controller.delivery_events[generation_id].is_set()
    assert controller.generation_events[generation_id].is_set()

@pytest.mark.asyncio
async def test_send_and_mark_delivered_rejects_obsolete_generation():
    controller = InterruptionController()
    websocket = FakeWebSocket()

    sender = OutboundMessageSender(websocket, controller)

    generation_id = await controller.start_generation()

    await controller.interrupt()

    payload = {
        "type": "ai_response",
        "generation_id": generation_id,
        "content": "Obsolete AI response"
    }

    delivered = await sender.send_and_mark_delivered(
        generation_id,
        payload
    )

    assert delivered is False
    assert websocket.sent_messages == []
    assert not controller.delivery_events[generation_id].is_set()

@pytest.mark.asyncio
async def test_interruption_waits_for_atomic_delivery():
    controller = InterruptionController()

    send_started = asyncio.Event()
    allow_send_to_finish = asyncio.Event()

    class PausedWebSocket:
        def __init__(self):
            self.sent_messages = []

        async def send_json(self, payload):
            
            send_started.set()

            await allow_send_to_finish.wait()

            self.sent_messages.append(payload)

    websocket = PausedWebSocket()
    sender = OutboundMessageSender(websocket, controller)

    generation_id = await controller.start_generation()

    payload = {
        "type": "ai_response",
        "generation_id": generation_id,
        "content": "Test AI response"
    }

    delivery_task = asyncio.create_task(
        sender.send_and_mark_delivered(generation_id, payload)
    )

    interruption_task = None

    try:
        
        await asyncio.wait_for(send_started.wait(), timeout=2)

        interruption_task = asyncio.create_task(
            controller.interrupt()
        )

        await asyncio.sleep(0)

        assert not interruption_task.done()
        assert controller.generation_id == generation_id
        assert not controller.delivery_events[generation_id].is_set()

    finally:
        
        allow_send_to_finish.set()

        await asyncio.wait_for(delivery_task, timeout=2)

        if interruption_task is not None:
            await asyncio.wait_for(interruption_task, timeout=2)

    assert delivery_task.result() is True
    assert websocket.sent_messages == [payload]
    assert controller.delivery_events[generation_id].is_set()
    assert controller.generation_id == generation_id + 1

@pytest.mark.asyncio
async def test_interruption_wins_before_atomic_delivery():
    controller = InterruptionController()
    websocket = FakeWebSocket()

    sender = OutboundMessageSender(websocket, controller)

    generation_id = await controller.start_generation()

    payload = {
        "type": "ai_response",
        "generation_id": generation_id,
        "content": "Obsolete AI response"
    }

    interruption_task = None
    delivery_task = None

    await controller.lock.acquire()

    try:
        # Queue interruption first.
        interruption_task = asyncio.create_task(
            controller.interrupt()
        )

        await asyncio.sleep(0)

        delivery_task = asyncio.create_task(
            sender.send_and_mark_delivered(
                generation_id,
                payload
            )
        )

        await asyncio.sleep(0)

        assert not interruption_task.done()
        assert not delivery_task.done()

    finally:
        
        controller.lock.release()

    new_generation_id = await asyncio.wait_for(
        interruption_task,
        timeout=2
    )

    delivered = await asyncio.wait_for(
        delivery_task,
        timeout=2
    )

    assert new_generation_id == generation_id + 1

    assert delivered is False
    assert websocket.sent_messages == []
    assert not controller.delivery_events[generation_id].is_set()

@pytest.mark.asyncio
async def test_failed_atomic_send_does_not_mark_delivery():
    controller = InterruptionController()

    class FailingWebSocket:
        def __init__(self):
            self.send_attempts = 0

        async def send_json(self, payload):
            self.send_attempts += 1

            raise RuntimeError("Simulated WebSocket send failure")

    websocket = FailingWebSocket()
    sender = OutboundMessageSender(websocket, controller)

    generation_id = await controller.start_generation()

    published = await controller.publish_result(
        generation_id,
        "Test AI response"
    )

    assert published is True

    payload = {
        "type": "ai_response",
        "generation_id": generation_id,
        "content": "Test AI response"
    }

    with pytest.raises(
        RuntimeError,
        match="Simulated WebSocket send failure"
    ):
        await sender.send_and_mark_delivered(
            generation_id,
            payload
        )

    assert websocket.send_attempts == 1

    assert controller.generation_events[generation_id].is_set()
    assert not controller.delivery_events[generation_id].is_set()

@pytest.mark.asyncio
async def test_completion_cannot_overtake_paused_ai_delivery():
    controller = InterruptionController()

    ai_send_started = asyncio.Event()
    allow_ai_send_to_finish = asyncio.Event()

    class PausedWebSocket:
        def __init__(self):
            self.sent_messages = []

        async def send_json(self, payload):
            if payload["type"] == "ai_response":
                ai_send_started.set()

                await allow_ai_send_to_finish.wait()

            self.sent_messages.append(payload)

    websocket = PausedWebSocket()
    sender = OutboundMessageSender(websocket, controller)

    generation_id = await controller.start_generation()

    published = await controller.publish_result(
        generation_id,
        "Test AI response"
    )

    assert published is True

    ai_payload = {
        "type": "ai_response",
        "generation_id": generation_id,
        "content": "Test AI response"
    }

    completion_task = None
    delivery_task = None

    async def notify_completion():
        completed = await controller.wait_for_delivery(
            generation_id,
            timeout=2
        )

        await sender.send_message({
            "type": "generation_completion",
            "generation_id": generation_id,
            "completed": completed
        })

    try:
       
        delivery_task = asyncio.create_task(
            sender.send_and_mark_delivered(
                generation_id,
                ai_payload
            )
        )

        await asyncio.wait_for(
            ai_send_started.wait(),
            timeout=2
        )

        completion_task = asyncio.create_task(
            notify_completion()
        )

        await asyncio.sleep(0)

        assert controller.generation_events[generation_id].is_set()
        assert not controller.delivery_events[generation_id].is_set()
        assert websocket.sent_messages == []
        assert not completion_task.done()

    finally:
        
        allow_ai_send_to_finish.set()

        if delivery_task is not None:
            await asyncio.wait_for(
                delivery_task,
                timeout=2
            )

        if completion_task is not None:
            await asyncio.wait_for(
                completion_task,
                timeout=3
            )

    assert delivery_task.result() is True
    assert websocket.sent_messages == [
        ai_payload,
        {
            "type": "generation_completion",
            "generation_id": generation_id,
            "completed": True
        }
    ]

    assert controller.delivery_events[generation_id].is_set()

@pytest.mark.asyncio
async def test_failed_ai_delivery_cannot_report_successful_completion():
    controller = InterruptionController()

    class FailingAIWebSocket:
        def __init__(self):
            self.sent_messages = []
            self.ai_send_attempts = 0

        async def send_json(self, payload):
            if payload["type"] == "ai_response":
                self.ai_send_attempts += 1

                raise RuntimeError(
                    "Simulated AI delivery failure"
                )

            self.sent_messages.append(payload)

    websocket = FailingAIWebSocket()
    sender = OutboundMessageSender(websocket, controller)

    generation_id = await controller.start_generation()

    published = await controller.publish_result(
        generation_id,
        "Test AI response"
    )

    assert published is True

    ai_payload = {
        "type": "ai_response",
        "generation_id": generation_id,
        "content": "Test AI response"
    }

    with pytest.raises(
        RuntimeError,
        match="Simulated AI delivery failure"
    ):
        await sender.send_and_mark_delivered(
            generation_id,
            ai_payload
        )

    assert controller.generation_events[generation_id].is_set()
    assert not controller.delivery_events[generation_id].is_set()

    assert websocket.ai_send_attempts == 1
    assert websocket.sent_messages == []

    async def notify_completion():
        completed = await controller.wait_for_delivery(
            generation_id,
            timeout=0.01
        )

        await sender.send_message({
            "type": "generation_completion",
            "generation_id": generation_id,
            "completed": completed
        })

    await asyncio.wait_for(
        notify_completion(),
        timeout=2
    )

    assert websocket.sent_messages == [
        {
            "type": "generation_completion",
            "generation_id": generation_id,
            "completed": False
        }
    ]

    assert not controller.delivery_events[generation_id].is_set()


@pytest.mark.asyncio
async def test_atomic_send_failure_releases_both_locks():
    controller = InterruptionController()

    class RecoveringWebSocket:
        def __init__(self):
            self.sent_messages = []
            self.fail_next_send = True

        async def send_json(self, payload):
            if self.fail_next_send:
                self.fail_next_send = False

                raise RuntimeError(
                    "Simulated one-time send failure"
                )

            self.sent_messages.append(payload)

    websocket = RecoveringWebSocket()
    sender = OutboundMessageSender(websocket, controller)

    generation_id = await controller.start_generation()

    ai_payload = {
        "type": "ai_response",
        "generation_id": generation_id,
        "content": "Test AI response"
    }

    with pytest.raises(
        RuntimeError,
        match="Simulated one-time send failure"
    ):
        await sender.send_and_mark_delivered(
            generation_id,
            ai_payload
        )

    assert not sender.send_lock.locked()
    assert not controller.lock.locked()
    assert not controller.delivery_events[generation_id].is_set()

    recovery_payload = {
        "type": "recovery_test",
        "message": "Sender is still usable"
    }

    await asyncio.wait_for(
        sender.send_message(recovery_payload),
        timeout=2
    )

    assert websocket.sent_messages == [
        recovery_payload
    ]

    new_generation_id = await asyncio.wait_for(
        controller.interrupt(),
        timeout=2
    )

    assert new_generation_id == generation_id + 1

    assert ai_payload not in websocket.sent_messages


@pytest.mark.asyncio
async def test_interruption_after_publication_rejects_old_delivery():
    controller = InterruptionController()
    websocket = FakeWebSocket()

    sender = OutboundMessageSender(websocket, controller)

    generation_id = await controller.start_generation()

    published = await controller.publish_result(
        generation_id,
        "Test AI response"
    )

    assert published is True
    assert controller.generation_events[generation_id].is_set()
    assert not controller.delivery_events[generation_id].is_set()

    new_generation_id = await controller.interrupt()

    assert new_generation_id == generation_id + 1

    old_payload = {
        "type": "ai_response",
        "generation_id": generation_id,
        "content": "Test AI response"
    }

    delivered = await sender.send_and_mark_delivered(
        generation_id,
        old_payload
    )

    assert delivered is False
    assert websocket.sent_messages == []
    assert controller.generation_events[generation_id].is_set()
    assert not controller.delivery_events[generation_id].is_set()

    completed = await controller.wait_for_delivery(
        generation_id,
        timeout=0.01
    )

    assert completed is False

@pytest.mark.asyncio
async def test_new_generation_recovers_after_obsolete_delivery_rejected():
    controller = InterruptionController()
    websocket = FakeWebSocket()

    sender = OutboundMessageSender(websocket, controller)

    old_generation_id = await controller.start_generation()

    old_published = await controller.publish_result(
        old_generation_id,
        "Old AI response"
    )

    assert old_published is True

    assert controller.generation_events[old_generation_id].is_set()
    assert not controller.delivery_events[old_generation_id].is_set()

    interrupted_generation_id = await controller.interrupt()

    assert interrupted_generation_id == old_generation_id + 1

    old_payload = {
        "type": "ai_response",
        "generation_id": old_generation_id,
        "content": "Old AI response"
    }

    old_delivered = await sender.send_and_mark_delivered(
        old_generation_id,
        old_payload
    )

    assert old_delivered is False
    assert websocket.sent_messages == []

    assert not controller.delivery_events[old_generation_id].is_set()

    new_generation_id = await controller.start_generation()

    assert new_generation_id == interrupted_generation_id + 1

    new_published = await controller.publish_result(
        new_generation_id,
        "Recovered AI response"
    )

    assert new_published is True

    new_payload = {
        "type": "ai_response",
        "generation_id": new_generation_id,
        "content": "Recovered AI response"
    }

    new_delivered = await sender.send_and_mark_delivered(
        new_generation_id,
        new_payload
    )

    assert new_delivered is True

    assert websocket.sent_messages == [
        new_payload
    ]

    assert not controller.delivery_events[old_generation_id].is_set()
    assert controller.delivery_events[new_generation_id].is_set()

    completed = await controller.wait_for_delivery(
        new_generation_id,
        timeout=0.01
    )

    assert completed is True

@pytest.mark.asyncio
async def test_delivery_events_are_isolated_across_generations():
    controller = InterruptionController()
    websocket = FakeWebSocket()

    sender = OutboundMessageSender(websocket, controller)

    old_generation_id = await controller.start_generation()

    old_published = await controller.publish_result(
        old_generation_id,
        "Old AI response"
    )

    assert old_published is True
    assert controller.generation_events[old_generation_id].is_set()
    assert not controller.delivery_events[old_generation_id].is_set()

    old_wait_task = asyncio.create_task(
        controller.wait_for_delivery(
            old_generation_id,
            timeout=0.1
        )
    )

    await asyncio.sleep(0)

    assert not old_wait_task.done()

    interrupted_generation_id = await controller.interrupt()

    assert interrupted_generation_id == old_generation_id + 1

    new_generation_id = await controller.start_generation()

    assert new_generation_id == interrupted_generation_id + 1

    new_published = await controller.publish_result(
        new_generation_id,
        "New AI response"
    )

    assert new_published is True

    new_payload = {
        "type": "ai_response",
        "generation_id": new_generation_id,
        "content": "New AI response"
    }

    new_delivered = await sender.send_and_mark_delivered(
        new_generation_id,
        new_payload
    )

    assert new_delivered is True
    assert controller.delivery_events[new_generation_id].is_set()
    assert not controller.delivery_events[old_generation_id].is_set()

    new_completed = await controller.wait_for_delivery(
        new_generation_id,
        timeout=0.01
    )

    assert new_completed is True

    old_completed = await asyncio.wait_for(
        old_wait_task,
        timeout=2
    )

    assert old_completed is False

    assert websocket.sent_messages == [
        new_payload
    ]

@pytest.mark.asyncio
async def test_atomic_sender_rejects_unknown_generation_before_sending():
    controller = InterruptionController()
    websocket = FakeWebSocket()

    sender = OutboundMessageSender(websocket, controller)

    original_generation_id = await controller.start_generation()
    unknown_generation_id = original_generation_id + 100

    assert unknown_generation_id not in controller.delivery_events

    controller.generation_id = unknown_generation_id

    payload = {
        "type": "ai_response",
        "generation_id": unknown_generation_id,
        "content": "This response must not be sent"
    }

    with pytest.raises(
        ValueError,
        match=f"Unknown generation ID: {unknown_generation_id}"
    ):
        await sender.send_and_mark_delivered(
            unknown_generation_id,
            payload
        )

    assert websocket.sent_messages == []
    assert unknown_generation_id not in controller.delivery_events
    assert not controller.delivery_events[original_generation_id].is_set()
    assert not sender.send_lock.locked()
    assert not controller.lock.locked()

@pytest.mark.asyncio
async def test_atomic_sender_recovers_after_unknown_generation_error():
    controller = InterruptionController()
    websocket = FakeWebSocket()

    sender = OutboundMessageSender(websocket, controller)

    original_generation_id = await controller.start_generation()

    unknown_generation_id = original_generation_id + 100

    assert unknown_generation_id not in controller.delivery_events

    controller.generation_id = unknown_generation_id

    invalid_payload = {
        "type": "ai_response",
        "generation_id": unknown_generation_id,
        "content": "Invalid response"
    }

    with pytest.raises(
        ValueError,
        match=f"Unknown generation ID: {unknown_generation_id}"
    ):
        await sender.send_and_mark_delivered(
            unknown_generation_id,
            invalid_payload
        )

    assert websocket.sent_messages == []
    assert unknown_generation_id not in controller.delivery_events
    assert not sender.send_lock.locked()
    assert not controller.lock.locked()

    recovery_generation_id = await controller.start_generation()

    assert recovery_generation_id == unknown_generation_id + 1

    published = await controller.publish_result(
        recovery_generation_id,
        "Recovered AI response"
    )

    assert published is True

    recovery_payload = {
        "type": "ai_response",
        "generation_id": recovery_generation_id,
        "content": "Recovered AI response"
    }

    delivered = await sender.send_and_mark_delivered(
        recovery_generation_id,
        recovery_payload
    )

    assert delivered is True
    assert websocket.sent_messages == [recovery_payload]
    assert controller.delivery_events[recovery_generation_id].is_set()

    completed = await controller.wait_for_delivery(
        recovery_generation_id,
        timeout=0.1
    )

    assert completed is True
    assert not sender.send_lock.locked()
    assert not controller.lock.locked()
