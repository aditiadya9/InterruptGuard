import asyncio
from fastapi.testclient import TestClient
from task_manager import TaskManager
from main import app
from unittest.mock import patch
import pytest

@pytest.fixture(autouse=True)
def disable_speech_generation(monkeypatch):
    import main
    monkeypatch.setattr(main, "get_speech_generator", lambda: None)

def test_websocket_interruption_and_recovery():
    
    with TestClient(app) as client:
        with client.websocket_connect("/ws") as websocket:

            websocket.send_json({
                "type": "start_generation"
            })

            first_response = websocket.receive_json()

            assert first_response["type"] == "generation_started"
            assert first_response["generation_id"] == 1

            websocket.send_json({
                "type": "interrupt"
            })

            interrupt_response = websocket.receive_json()

            assert interrupt_response["type"] == "interruption_acknowledged"
            assert interrupt_response["generation_id"] == 2

            websocket.send_json({
                "type": "start_generation"
            })

            recovery_response = websocket.receive_json()

            assert recovery_response["type"] == "generation_started"
            assert recovery_response["generation_id"] == 3

            websocket.send_json({
                "type": "wait_for_generation",
                "generation_id": 3
            })

            ai_response = websocket.receive_json()

            assert ai_response == {
                "type": "ai_response",
                "generation_id": 3,
                "content": "Hello! This is a simulated AI response."
            }

            completion_response = websocket.receive_json()

            print("Completion response:", completion_response)

            assert completion_response == {
                "type": "generation_completion",
                "generation_id": 3,
                "completed": True
            }

def test_interrupt_while_completion_waits():

    with TestClient(app) as client:

        with client.websocket_connect("/ws") as websocket:

            websocket.send_json({
                "type": "start_generation"
            })

            started = websocket.receive_json()

            assert started["type"] == "generation_started"
            assert started["generation_id"] == 1

            websocket.send_json({
                "type": "wait_for_generation",
                "generation_id": 1
            })

            websocket.send_json({
                "type": "interrupt"
            })

            interruption = websocket.receive_json()

            print("Interruption response:", interruption)

            assert interruption["type"] == "interruption_acknowledged"
            assert interruption["generation_id"] == 2

            completion = websocket.receive_json()

            print("Interrupted generation completion:", completion)

            assert completion["type"] == "generation_completion"
            assert completion["generation_id"] == 1
            assert completion["completed"] is False

def test_disconnect_cancels_active_generation(monkeypatch):

    captured_tasks = []

    original_start_task = TaskManager.start_task

    def capture_start_task(self, coroutine):
        task = original_start_task(self, coroutine)
        captured_tasks.append(task)
        return task

    monkeypatch.setattr(
        TaskManager,
        "start_task",
        capture_start_task
    )

    with TestClient(app) as client:

        with client.websocket_connect("/ws") as websocket:

            websocket.send_json({
                "type": "start_generation"
            })

            response = websocket.receive_json()

            assert response["type"] == "generation_started"
            assert response["generation_id"] == 1

            assert len(captured_tasks) == 1

        task = captured_tasks[0]

        assert task.done() is True
        assert task.cancelled() is True

def test_interrupted_generation_completion_notification():
    from fastapi.testclient import TestClient
    from main import app

    client = TestClient(app)

    with client.websocket_connect("/ws") as websocket:
        # Start Generation 1.
        websocket.send_json({"type": "start_generation"})

        started = websocket.receive_json()

        assert started["type"] == "generation_started"
        assert started["generation_id"] == 1

        websocket.send_json({
            "type": "wait_for_generation",
            "generation_id": 1
        })

        websocket.send_json({"type": "interrupt"})

        acknowledgement = websocket.receive_json()

        assert acknowledgement == {
            "type": "interruption_acknowledged",
            "generation_id": 2
        }

        notification = websocket.receive_json()

        assert notification == {
            "type": "generation_completion",
            "generation_id": 1,
            "completed": False
        }

def test_simulated_ai_response_is_delivered_to_client():
    from fastapi.testclient import TestClient
    from main import app

    client = TestClient(app)

    with client.websocket_connect("/ws") as websocket:
        
        websocket.send_json({
            "type": "start_generation"
        })

        started = websocket.receive_json()

        assert started == {
            "type": "generation_started",
            "generation_id": 1
        }

        websocket.send_json({
            "type": "wait_for_generation",
            "generation_id": 1
        })

        response = websocket.receive_json()

        assert response == {
            "type": "ai_response",
            "generation_id": 1,
            "content": "Hello! This is a simulated AI response."
        }

        completion = websocket.receive_json()

        assert completion == {
            "type": "generation_completion",
            "generation_id": 1,
            "completed": True
        }

@pytest.mark.asyncio
async def test_publication_can_overtake_ai_delivery():
    from interruption import InterruptionController
    from main import simulated_ai_response

    controller = InterruptionController()

    delivery_started = asyncio.Event()
    allow_delivery = asyncio.Event()

    class PausedSender:
        async def send_and_mark_delivered(self, generation_id, payload):
            delivery_started.set()
            await allow_delivery.wait()

            return True

    sender = PausedSender()

    generation_id = await controller.start_generation()

    original_sleep = asyncio.sleep

    async def immediate_sleep(delay):
        if delay == 3:
            return
        await original_sleep(delay)

    worker_task = None

    try:
        with patch("main.asyncio.sleep", side_effect=immediate_sleep):
            worker_task = asyncio.create_task(
                simulated_ai_response(controller, generation_id, sender)
            )

            await asyncio.wait_for(delivery_started.wait(), timeout=2)

            assert not worker_task.done()
            assert controller.generation_events[generation_id].is_set()

    finally:
        
        allow_delivery.set()

        if worker_task is not None:
            await asyncio.wait_for(worker_task, timeout=2)

@pytest.mark.asyncio
async def test_successful_completion_waits_for_ai_delivery():
    from interruption import InterruptionController
    from main import simulated_ai_response

    controller = InterruptionController()

    delivery_started = asyncio.Event()
    allow_delivery = asyncio.Event()

    class PausedSender:
        async def send_and_mark_delivered(self, generation_id, payload):
            delivery_started.set()

            await allow_delivery.wait()

            return True

    sender = PausedSender()

    generation_id = await controller.start_generation()

    original_sleep = asyncio.sleep

    async def immediate_sleep(delay):
        if delay == 3:
            return
        await original_sleep(delay)

    worker_task = None

    try:
        with patch("main.asyncio.sleep", side_effect=immediate_sleep):
            worker_task = asyncio.create_task(
                simulated_ai_response(
                    controller,
                    generation_id,
                    sender
                )
            )

            await asyncio.wait_for(
                delivery_started.wait(),
                timeout=2
            )

            assert controller.generation_events[generation_id].is_set()
            
            delivered = await controller.wait_for_delivery(
                generation_id,
                timeout=0.01
            )

            assert delivered is False

    finally:
        allow_delivery.set()

        if worker_task is not None:
            await asyncio.wait_for(worker_task, timeout=2)

def test_successful_generation_completion_follows_ai_response():
    from fastapi.testclient import TestClient
    from main import app

    client = TestClient(app)

    with client.websocket_connect("/ws") as websocket:
        
        websocket.send_json({
            "type": "start_generation"
        })

        started = websocket.receive_json()

        assert started["type"] == "generation_started"

        generation_id = started["generation_id"]

        websocket.send_json({
            "type": "wait_for_generation",
            "generation_id": generation_id
        })

        first_message = websocket.receive_json()

        assert first_message["type"] == "ai_response"
        assert first_message["generation_id"] == generation_id
        assert first_message["content"] == (
            "Hello! This is a simulated AI response."
        )

        second_message = websocket.receive_json()

        assert second_message == {
            "type": "generation_completion",
            "generation_id": generation_id,
            "completed": True
        }

def test_interrupted_generation_reports_incomplete_delivery():
    from fastapi.testclient import TestClient
    from main import app

    client = TestClient(app)

    with client.websocket_connect("/ws") as websocket:
        
        websocket.send_json({
            "type": "start_generation"
        })

        started = websocket.receive_json()

        assert started["type"] == "generation_started"

        generation_id = started["generation_id"]

        websocket.send_json({
            "type": "wait_for_generation",
            "generation_id": generation_id
        })

        websocket.send_json({
            "type": "interrupt"
        })

        acknowledged = websocket.receive_json()

        assert acknowledged["type"] == "interruption_acknowledged"

        completion = websocket.receive_json()

        assert completion == {
            "type": "generation_completion",
            "generation_id": generation_id,
            "completed": False
        }

def test_websocket_recovers_after_interrupted_generation():
    from fastapi.testclient import TestClient
    from main import app

    client = TestClient(app)

    with client.websocket_connect("/ws") as websocket:

        websocket.send_json({
            "type": "start_generation"
        })

        first_started = websocket.receive_json()

        assert first_started["type"] == "generation_started"

        old_generation_id = first_started["generation_id"]

        websocket.send_json({
            "type": "wait_for_generation",
            "generation_id": old_generation_id
        })

        websocket.send_json({
            "type": "interrupt"
        })

        interruption_ack = websocket.receive_json()

        assert interruption_ack["type"] == "interruption_acknowledged"

        old_completion = websocket.receive_json()

        assert old_completion == {
            "type": "generation_completion",
            "generation_id": old_generation_id,
            "completed": False
        }

        websocket.send_json({
            "type": "start_generation"
        })

        second_started = websocket.receive_json()

        assert second_started["type"] == "generation_started"

        new_generation_id = second_started["generation_id"]

        assert new_generation_id == old_generation_id + 2

        websocket.send_json({
            "type": "wait_for_generation",
            "generation_id": new_generation_id
        })

        new_response = websocket.receive_json()

        assert new_response["type"] == "ai_response"
        assert new_response["generation_id"] == new_generation_id
        assert new_response["content"] == (
            "Hello! This is a simulated AI response."
        )

        new_completion = websocket.receive_json()

        assert new_completion == {
            "type": "generation_completion",
            "generation_id": new_generation_id,
            "completed": True
        }

def test_recovery_proceeds_while_old_completion_waiter_is_pending():
    from fastapi.testclient import TestClient
    from main import app

    client = TestClient(app)

    with client.websocket_connect("/ws") as websocket:

        websocket.send_json({
            "type": "start_generation"
        })

        first_started = websocket.receive_json()

        assert first_started["type"] == "generation_started"

        old_generation_id = first_started["generation_id"]

        websocket.send_json({
            "type": "wait_for_generation",
            "generation_id": old_generation_id
        })

        websocket.send_json({
            "type": "interrupt"
        })

        interruption_ack = websocket.receive_json()

        assert interruption_ack["type"] == "interruption_acknowledged"

        websocket.send_json({
            "type": "start_generation"
        })

        first_message = websocket.receive_json()

        old_completion = None

        if first_message["type"] == "generation_completion":
            
            old_completion = first_message

            assert old_completion == {
                "type": "generation_completion",
                "generation_id": old_generation_id,
                "completed": False
            }

            recovery_started = websocket.receive_json()

        else:
            recovery_started = first_message

        assert recovery_started["type"] == "generation_started"

        new_generation_id = recovery_started["generation_id"]


        assert new_generation_id == old_generation_id + 2

        websocket.send_json({
            "type": "wait_for_generation",
            "generation_id": new_generation_id
        })

        remaining_count = 2 if old_completion is not None else 3

        received_messages = [
            websocket.receive_json()
            for _ in range(remaining_count)
        ]

        if old_completion is not None:
            received_messages.insert(0, old_completion)

        ai_responses = [
            message
            for message in received_messages
            if message["type"] == "ai_response"
        ]

        assert len(ai_responses) == 1

        assert ai_responses[0]["generation_id"] == new_generation_id

        assert ai_responses[0]["content"] == (
            "Hello! This is a simulated AI response."
        )

        completion_messages = [
            message
            for message in received_messages
            if message["type"] == "generation_completion"
        ]

        assert len(completion_messages) == 2

        completions_by_generation = {
            message["generation_id"]: message["completed"]
            for message in completion_messages
        }

        assert completions_by_generation[old_generation_id] is False
        assert completions_by_generation[new_generation_id] is True

        response_index = received_messages.index(ai_responses[0])

        new_completion_index = next(
            index
            for index, message in enumerate(received_messages)
            if (
                message["type"] == "generation_completion"
                and message["generation_id"] == new_generation_id
            )
        )

        assert response_index < new_completion_index

def test_multiple_completion_requests_for_same_generation():
    from fastapi.testclient import TestClient
    from main import app

    client = TestClient(app)

    with client.websocket_connect("/ws") as websocket:

        websocket.send_json({
            "type": "start_generation"
        })

        started = websocket.receive_json()

        assert started["type"] == "generation_started"

        generation_id = started["generation_id"]
        websocket.send_json({
            "type": "wait_for_generation",
            "generation_id": generation_id
        })

        websocket.send_json({
            "type": "wait_for_generation",
            "generation_id": generation_id
        })

        response = websocket.receive_json()

        assert response["type"] == "ai_response"
        assert response["generation_id"] == generation_id
        assert response["content"] == (
            "Hello! This is a simulated AI response."
        )

        first_completion = websocket.receive_json()
        second_completion = websocket.receive_json()

        expected_completion = {
            "type": "generation_completion",
            "generation_id": generation_id,
            "completed": True
        }

        assert first_completion == expected_completion
        assert second_completion == expected_completion

def test_multiple_completion_requests_for_interrupted_generation():
    from fastapi.testclient import TestClient
    from main import app

    client = TestClient(app)

    with client.websocket_connect("/ws") as websocket:

        websocket.send_json({
            "type": "start_generation"
        })

        started = websocket.receive_json()

        assert started["type"] == "generation_started"

        generation_id = started["generation_id"]
        websocket.send_json({
            "type": "wait_for_generation",
            "generation_id": generation_id
        })

        websocket.send_json({
            "type": "wait_for_generation",
            "generation_id": generation_id
        })

        websocket.send_json({
            "type": "interrupt"
        })

        interruption_ack = websocket.receive_json()

        assert interruption_ack["type"] == "interruption_acknowledged"

        first_completion = websocket.receive_json()
        second_completion = websocket.receive_json()

        expected_completion = {
            "type": "generation_completion",
            "generation_id": generation_id,
            "completed": False
        }

        assert first_completion == expected_completion
        assert second_completion == expected_completion

def test_multiple_interruptions_preserve_websocket_completion_results():
    from fastapi.testclient import TestClient
    from main import app

    client = TestClient(app)

    with client.websocket_connect("/ws") as websocket:
        websocket.send_json({
            "type": "start_generation"
        })

        first_started = websocket.receive_json()

        assert first_started["type"] == "generation_started"

        first_generation_id = first_started["generation_id"]

        websocket.send_json({
            "type": "wait_for_generation",
            "generation_id": first_generation_id
        })

        websocket.send_json({
            "type": "interrupt"
        })

        first_ack = websocket.receive_json()

        assert first_ack["type"] == "interruption_acknowledged"

        websocket.send_json({
            "type": "start_generation"
        })

        messages = []

        while True:
            message = websocket.receive_json()
            messages.append(message)

            if message["type"] == "generation_started":
                second_generation_id = message["generation_id"]
                break

        assert second_generation_id == first_generation_id + 2

        websocket.send_json({
            "type": "wait_for_generation",
            "generation_id": second_generation_id
        })

        websocket.send_json({
            "type": "interrupt"
        })

        while True:
            message = websocket.receive_json()
            messages.append(message)

            if message["type"] == "interruption_acknowledged":
                break

        websocket.send_json({
            "type": "start_generation"
        })

        while True:
            message = websocket.receive_json()
            messages.append(message)

            if message["type"] == "generation_started":
                third_generation_id = message["generation_id"]
                break

        assert third_generation_id == second_generation_id + 2

        websocket.send_json({
            "type": "wait_for_generation",
            "generation_id": third_generation_id
        })

        expected_completion_ids = {
            first_generation_id,
            second_generation_id,
            third_generation_id
        }

        received_completion_ids = {
            message["generation_id"]
            for message in messages
            if message["type"] == "generation_completion"
        }

        received_ai_response = any(
            message["type"] == "ai_response"
            and message["generation_id"] == third_generation_id
            for message in messages
        )

        while (
            received_completion_ids != expected_completion_ids
            or not received_ai_response
        ):
            message = websocket.receive_json()
            messages.append(message)

            if message["type"] == "generation_completion":
                received_completion_ids.add(message["generation_id"])

            if (
                message["type"] == "ai_response"
                and message["generation_id"] == third_generation_id
            ):
                received_ai_response = True

        completion_messages = [
            message
            for message in messages
            if message["type"] == "generation_completion"
        ]

        assert len(completion_messages) == 3

        completion_results = {
            message["generation_id"]: message["completed"]
            for message in completion_messages
        }

        assert completion_results == {
            first_generation_id: False,
            second_generation_id: False,
            third_generation_id: True
        }

        ai_responses = [
            message
            for message in messages
            if message["type"] == "ai_response"
        ]

        assert len(ai_responses) == 1

        assert ai_responses[0]["generation_id"] == third_generation_id

        assert messages.index(ai_responses[0]) < messages.index(
            next(
                message
                for message in completion_messages
                if message["generation_id"] == third_generation_id
            )
        )

def test_disconnect_cleans_up_pending_completion_and_ai_tasks(
    monkeypatch,
    capfd
):
    from fastapi.testclient import TestClient
    from main import app
    from task_manager import TaskManager

    captured_tasks = []

    original_start_task = TaskManager.start_task

    def capture_start_task(self, coroutine):
        task = original_start_task(self, coroutine)
        captured_tasks.append(task)
        return task

    monkeypatch.setattr(
        TaskManager,
        "start_task",
        capture_start_task
    )

    with TestClient(app) as client:
        with client.websocket_connect("/ws") as websocket:
            websocket.send_json({
                "type": "start_generation"
            })

            started = websocket.receive_json()

            assert started["type"] == "generation_started"

            generation_id = started["generation_id"]

            websocket.send_json({
                "type": "wait_for_generation",
                "generation_id": generation_id
            })

            websocket.send_text("disconnect_check")

            echoed = websocket.receive_json()

            assert echoed == {
                "type": "message",
                "content": "Backend received: disconnect_check"
            }

        assert len(captured_tasks) == 1

        ai_task = captured_tasks[0]

        assert ai_task.done() is True
        assert ai_task.cancelled() is True

    output = capfd.readouterr().out

    assert "WebSocket disconnected" in output
    assert "WebSocket completion tasks cleaned up." in output
    assert "Active AI generation cleaned up." in output

def test_disconnect_cleans_up_multiple_pending_completion_tasks(
    monkeypatch,
    capfd
):
    from fastapi.testclient import TestClient
    from main import app
    from task_manager import TaskManager

    captured_ai_tasks = []

    original_start_task = TaskManager.start_task

    def capture_start_task(self, coroutine):
        task = original_start_task(self, coroutine)
        captured_ai_tasks.append(task)
        return task

    monkeypatch.setattr(
        TaskManager,
        "start_task",
        capture_start_task
    )

    with TestClient(app) as client:
        with client.websocket_connect("/ws") as websocket:
            websocket.send_json({
                "type": "start_generation"
            })

            started = websocket.receive_json()

            assert started["type"] == "generation_started"

            generation_id = started["generation_id"]

            for _ in range(3):
                websocket.send_json({
                    "type": "wait_for_generation",
                    "generation_id": generation_id
                })

            websocket.send_text("multiple_cleanup_check")

            echoed = websocket.receive_json()

            assert echoed == {
                "type": "message",
                "content": "Backend received: multiple_cleanup_check"
            }

        assert len(captured_ai_tasks) == 1
        assert captured_ai_tasks[0].done() is True
        assert captured_ai_tasks[0].cancelled() is True

    output = capfd.readouterr().out

    assert output.count(
        f"Waiting for Generation {generation_id} in background..."
    ) == 3

    assert "WebSocket disconnected" in output
    assert "WebSocket completion tasks cleaned up." in output
    assert "Active AI generation cleaned up." in output

def test_websocket_streaming_delivers_ordered_chunks():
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

            assert "".join(received_chunks) == (
                "Hello! This is a simulated streaming AI response."
            )

def test_websocket_streaming_stops_after_interruption():
    from fastapi.testclient import TestClient
    from main import app

    with TestClient(app) as client:
        with client.websocket_connect("/ws") as websocket:
            websocket.send_json({
                "type": "start_streaming"
            })

            started = websocket.receive_json()

            assert started["type"] == "generation_started"

            generation_id = started["generation_id"]

            first_chunk = websocket.receive_json()

            assert first_chunk == {
                "type": "ai_chunk",
                "generation_id": generation_id,
                "content": "Hello!"
            }

            websocket.send_json({
                "type": "interrupt"
            })

            interrupted = websocket.receive_json()

            assert interrupted["type"] == "interruption_acknowledged"

            websocket.send_json({
                "type": "echo",
                "content": "stream interruption checkpoint"
            })
           
            echoed = websocket.receive_json()

            assert echoed["type"] == "message"

            assert echoed["content"] == (
                'Backend received: {"type":"echo","content":"stream interruption checkpoint"}'
            )

def test_interrupted_stream_does_not_contaminate_next_generation():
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

            first_started = websocket.receive_json()

            assert first_started["type"] == "generation_started"

            first_generation_id = first_started["generation_id"]

            first_chunk = websocket.receive_json()

            assert first_chunk == {
                "type": "ai_chunk",
                "generation_id": first_generation_id,
                "content": "Hello!"
            }

            websocket.send_json({
                "type": "interrupt"
            })

            interruption = websocket.receive_json()

            assert interruption["type"] == "interruption_acknowledged"

            websocket.send_json({
                "type": "start_streaming"
            })

            second_started = websocket.receive_json()

            assert second_started["type"] == "generation_started"

            second_generation_id = second_started["generation_id"]

            assert second_generation_id > first_generation_id

            received_chunks = []

            for _ in range(5):
                message = websocket.receive_json()

                assert message["type"] == "ai_chunk"

                assert message["generation_id"] == second_generation_id

                received_chunks.append(message["content"])

            assert received_chunks == expected_chunks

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

def test_interrupted_stream_recovery_completes_only_new_generation():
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

            first_started = websocket.receive_json()

            assert first_started["type"] == "generation_started"

            first_generation_id = first_started["generation_id"]

            first_chunk = websocket.receive_json()

            assert first_chunk == {
                "type": "ai_chunk",
                "generation_id": first_generation_id,
                "content": "Hello!"
            }

            websocket.send_json({
                "type": "interrupt"
            })

            interruption = websocket.receive_json()

            assert interruption["type"] == "interruption_acknowledged"

            websocket.send_json({
                "type": "start_streaming"
            })

            second_started = websocket.receive_json()

            assert second_started["type"] == "generation_started"

            second_generation_id = second_started["generation_id"]

            assert second_generation_id > first_generation_id

            received_chunks = []

            for _ in range(5):
                message = websocket.receive_json()

                assert message["type"] == "ai_chunk"

                assert message["generation_id"] == second_generation_id

                received_chunks.append(message["content"])

            assert received_chunks == expected_chunks

            completion = websocket.receive_json()

            assert completion == {
                "type": "stream_complete",
                "generation_id": second_generation_id
            }
