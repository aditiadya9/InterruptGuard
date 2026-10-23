import asyncio
import pytest
from interruption import InterruptionController

@pytest.mark.asyncio
async def test_generation_invalidation():

    controller = InterruptionController()

    generation_1 = await controller.start_generation()

    assert await controller.is_valid(generation_1) is True

    await controller.interrupt()

    assert await controller.is_valid(generation_1) is False

    generation_2 = await controller.start_generation()

    assert generation_2 > generation_1

    assert await controller.is_valid(generation_2) is True

    print("Generation fencing test passed!")

@pytest.mark.asyncio
async def test_obsolete_result_cannot_be_published():

    controller = InterruptionController()

    old_generation = await controller.start_generation()

    await controller.interrupt()

    published = await controller.publish_result(
        old_generation,
        "This result must be rejected."
    )

    assert published is False
    assert controller.accepted_results == []

@pytest.mark.asyncio
async def test_current_generation_can_publish():

    controller = InterruptionController()

    generation = await controller.start_generation()

    published = await controller.publish_result(
        generation,
        "This is a valid result."
    )

    assert published is True

    assert controller.accepted_results == [
        {
            "generation_id": generation,
            "result": "This is a valid result."
        }
    ]

@pytest.mark.asyncio
async def test_valid_publication_sets_completion_signal():
    controller = InterruptionController()

    assert controller.result_published.is_set() is False

    generation = await controller.start_generation()

    published = await controller.publish_result(
        generation,
        "Valid AI response"
    )

    assert published is True
    assert controller.result_published.is_set() is True

@pytest.mark.asyncio
async def test_obsolete_publication_does_not_set_completion_signal():
    controller = InterruptionController()

    old_generation = await controller.start_generation()

    await controller.interrupt()

    published = await controller.publish_result(
        old_generation,
        "Obsolete AI response"
    )

    assert published is False
    assert controller.result_published.is_set() is False
    assert controller.accepted_results == []

@pytest.mark.asyncio
async def test_completion_signal_is_generation_specific():
    controller = InterruptionController()

    generation_1 = await controller.start_generation()

    event_1 = controller.generation_events[generation_1]

    assert event_1.is_set() is False

    await controller.interrupt()

    generation_3 = await controller.start_generation()

    event_3 = controller.generation_events[generation_3]

    assert event_3.is_set() is False

    old_published = await controller.publish_result(
        generation_1,
        "Obsolete response"
    )

    assert old_published is False
    assert event_1.is_set() is False
    assert event_3.is_set() is False

    new_published = await controller.publish_result(
        generation_3,
        "Recovery response"
    )

    assert new_published is True
    assert event_1.is_set() is False
    assert event_3.is_set() is True

@pytest.mark.asyncio
async def test_wait_for_generation_success():
    controller = InterruptionController()

    generation = await controller.start_generation()

    await controller.publish_result(
        generation,
        "Completed response"
    )

    completed = await controller.wait_for_generation(
        generation,
        timeout=1
    )

    assert completed is True

@pytest.mark.asyncio
async def test_wait_for_generation_timeout():
    controller = InterruptionController()
    generation = await controller.start_generation()

    completed = await controller.wait_for_generation(
        generation,
        timeout=0.1
    )

    assert completed is False

@pytest.mark.asyncio
async def test_wait_for_unknown_generation():
    controller = InterruptionController()

    with pytest.raises(ValueError):
        await controller.wait_for_generation(
            999,
            timeout=1
        )

@pytest.mark.asyncio
async def test_waiter_wakes_when_generation_publishes():
    controller = InterruptionController()

    generation = await controller.start_generation()

    waiter = asyncio.create_task(
        controller.wait_for_generation(
            generation,
            timeout=2
        )
    )

    await asyncio.sleep(0)

    assert waiter.done() is False

    published = await controller.publish_result(
        generation,
        "AI response completed"
    )

    assert published is True

    completed = await asyncio.wait_for(
        waiter,
        timeout=1
    )

    assert completed is True
    assert controller.generation_events[generation].is_set() is True

@pytest.mark.asyncio
async def test_publication_does_not_signal_delivery():
    controller = InterruptionController()

    generation_id = await controller.start_generation()
    publication_event = controller.generation_events[generation_id]
    delivery_event = controller.delivery_events[generation_id]

    assert not publication_event.is_set()
    assert not delivery_event.is_set()

    published = await controller.publish_result(
        generation_id,
        "Test AI response"
    )

    assert published is True
    assert publication_event.is_set()
    assert not delivery_event.is_set()

@pytest.mark.asyncio
async def test_current_generation_can_be_marked_delivered():
    controller = InterruptionController()
    generation_id = await controller.start_generation()

    assert not controller.delivery_events[generation_id].is_set()

    published = await controller.publish_result(
        generation_id,
        "Test AI response"
    )

    assert published is True
    assert controller.generation_events[generation_id].is_set()
    assert not controller.delivery_events[generation_id].is_set()

    delivered = await controller.mark_generation_delivered(
        generation_id
    )

    assert delivered is True
    assert controller.delivery_events[generation_id].is_set()

@pytest.mark.asyncio
async def test_obsolete_generation_cannot_be_marked_delivered():
    controller = InterruptionController()
    generation_id = await controller.start_generation()

    published = await controller.publish_result(
        generation_id,
        "Test AI response"
    )

    assert published is True
    assert controller.generation_events[generation_id].is_set()
    assert not controller.delivery_events[generation_id].is_set()

    new_generation_id = await controller.interrupt()

    assert new_generation_id != generation_id

    delivered = await controller.mark_generation_delivered(
        generation_id
    )

    assert delivered is False
    assert not controller.delivery_events[generation_id].is_set()

@pytest.mark.asyncio
async def test_wait_for_delivery_requires_delivery_event():
    controller = InterruptionController()

    generation_id = await controller.start_generation()

    published = await controller.publish_result(
        generation_id,
        "Test AI response"
    )

    assert published is True

    assert controller.generation_events[generation_id].is_set()
    assert not controller.delivery_events[generation_id].is_set()

    delivered = await controller.wait_for_delivery(
        generation_id,
        timeout=0.01
    )

    assert delivered is False

    marked = await controller.mark_generation_delivered(
        generation_id
    )

    assert marked is True

    delivered = await controller.wait_for_delivery(
        generation_id,
        timeout=0.01
    )

    assert delivered is True

@pytest.mark.asyncio
async def test_mark_delivery_rejects_unknown_generation():
    controller = InterruptionController()
    generation_id = await controller.start_generation()
    unknown_generation_id = generation_id + 100

    assert unknown_generation_id not in controller.delivery_events

    controller.generation_id = unknown_generation_id

    with pytest.raises(
        ValueError,
        match=f"Unknown generation ID: {unknown_generation_id}"
    ):
        await controller.mark_generation_delivered(
            unknown_generation_id
        )

    assert unknown_generation_id not in controller.delivery_events
    assert not controller.delivery_events[generation_id].is_set()
    assert controller.generation_id == unknown_generation_id

@pytest.mark.asyncio
async def test_interruption_wakes_pending_delivery_waiter_promptly():
    controller = InterruptionController()
    generation_id = await controller.start_generation()

    assert not controller.delivery_events[generation_id].is_set()

    waiter = asyncio.create_task(
        controller.wait_for_delivery(
            generation_id,
            timeout=5
        )
    )

    await asyncio.sleep(0)

    assert not waiter.done()

    interrupted_generation_id = await controller.interrupt()

    assert interrupted_generation_id == generation_id + 1

    try:
        completed = await asyncio.wait_for(
            waiter,
            timeout=0.5
        )
    finally:
        
        if not waiter.done():
            waiter.cancel()
            await asyncio.gather(
                waiter,
                return_exceptions=True
            )

    assert completed is False
    assert not controller.delivery_events[generation_id].is_set()

@pytest.mark.asyncio
async def test_successful_delivery_remains_complete_after_interruption():
    controller = InterruptionController()

    generation_id = await controller.start_generation()

    delivered = await controller.mark_generation_delivered(
        generation_id
    )

    assert delivered is True

    assert controller.delivery_events[generation_id].is_set()

    completed_before = await controller.wait_for_delivery(
        generation_id,
        timeout=0.1
    )

    assert completed_before is True

    interrupted_generation_id = await controller.interrupt()

    assert interrupted_generation_id == generation_id + 1

    assert controller.interruption_events[generation_id].is_set()

    assert controller.delivery_events[generation_id].is_set()

    completed_after = await controller.wait_for_delivery(
        generation_id,
        timeout=0.1
    )

    assert completed_after is True

@pytest.mark.asyncio
async def test_interruption_before_delivery_rejects_old_delivery_marking():
    controller = InterruptionController()

    generation_id = await controller.start_generation()

    assert not controller.delivery_events[generation_id].is_set()
    assert not controller.interruption_events[generation_id].is_set()

    interrupted_generation_id = await controller.interrupt()

    assert interrupted_generation_id == generation_id + 1

    assert controller.interruption_events[generation_id].is_set()
    assert not controller.delivery_events[generation_id].is_set()

    delivered = await controller.mark_generation_delivered(
        generation_id
    )

    assert delivered is False

    assert not controller.delivery_events[generation_id].is_set()

    completed = await controller.wait_for_delivery(
        generation_id,
        timeout=0.1
    )

    assert completed is False

    assert controller.generation_id == interrupted_generation_id

@pytest.mark.asyncio
async def test_interruption_wakes_multiple_delivery_waiters_promptly():
    controller = InterruptionController()

    generation_id = await controller.start_generation()

    waiters = [
        asyncio.create_task(
            controller.wait_for_delivery(
                generation_id,
                timeout=5
            )
        )
        for _ in range(3)
    ]

    try:
        await asyncio.sleep(0)

        assert all(not waiter.done() for waiter in waiters)

        assert not controller.delivery_events[generation_id].is_set()
        assert not controller.interruption_events[generation_id].is_set()

        interrupted_generation_id = await controller.interrupt()

        assert interrupted_generation_id == generation_id + 1

        results = await asyncio.wait_for(
            asyncio.gather(*waiters),
            timeout=0.5
        )

        assert results == [False, False, False]

        assert controller.interruption_events[generation_id].is_set()
        assert not controller.delivery_events[generation_id].is_set()

        assert all(waiter.done() for waiter in waiters)

    finally:
        for waiter in waiters:
            if not waiter.done():
                waiter.cancel()

        await asyncio.gather(
            *waiters,
            return_exceptions=True
        )

@pytest.mark.asyncio
async def test_successful_delivery_wakes_multiple_waiters_promptly():
    controller = InterruptionController()

    generation_id = await controller.start_generation()

    waiters = [
        asyncio.create_task(
            controller.wait_for_delivery(
                generation_id,
                timeout=5
            )
        )
        for _ in range(3)
    ]

    try:
        await asyncio.sleep(0)

        assert all(not waiter.done() for waiter in waiters)

        assert not controller.delivery_events[generation_id].is_set()
        assert not controller.interruption_events[generation_id].is_set()

        delivered = await controller.mark_generation_delivered(
            generation_id
        )

        assert delivered is True

        results = await asyncio.wait_for(
            asyncio.gather(*waiters),
            timeout=0.5
        )

        assert results == [True, True, True]

        assert controller.delivery_events[generation_id].is_set()
        assert not controller.interruption_events[generation_id].is_set()

        assert all(waiter.done() for waiter in waiters)

        assert controller.generation_id == generation_id

    finally:
        for waiter in waiters:
            if not waiter.done():
                waiter.cancel()

        await asyncio.gather(
            *waiters,
            return_exceptions=True
        )

@pytest.mark.asyncio
async def test_delivery_waiter_timeout_preserves_generation_state():
    controller = InterruptionController()

    generation_id = await controller.start_generation()

    assert not controller.delivery_events[generation_id].is_set()
    assert not controller.interruption_events[generation_id].is_set()

    completed = await controller.wait_for_delivery(
        generation_id,
        timeout=0.05
    )

    assert completed is False

    assert not controller.delivery_events[generation_id].is_set()
    assert not controller.interruption_events[generation_id].is_set()

    assert controller.generation_id == generation_id

    delivered = await controller.mark_generation_delivered(
        generation_id
    )

    assert delivered is True

    completed_after_delivery = await controller.wait_for_delivery(
        generation_id,
        timeout=0.1
    )

    assert completed_after_delivery is True

@pytest.mark.asyncio
async def test_one_delivery_waiter_timeout_does_not_affect_another_waiter():
    controller = InterruptionController()

    generation_id = await controller.start_generation()

    short_waiter = asyncio.create_task(
        controller.wait_for_delivery(
            generation_id,
            timeout=0.05
        )
    )

    long_waiter = asyncio.create_task(
        controller.wait_for_delivery(
            generation_id,
            timeout=5
        )
    )

    try:
        short_result = await asyncio.wait_for(
            short_waiter,
            timeout=1
        )

        assert short_result is False

        assert not long_waiter.done()

        assert not controller.delivery_events[generation_id].is_set()
        assert not controller.interruption_events[generation_id].is_set()

        delivered = await controller.mark_generation_delivered(
            generation_id
        )

        assert delivered is True

        long_result = await asyncio.wait_for(
            long_waiter,
            timeout=0.5
        )

        assert long_result is True

        assert controller.delivery_events[generation_id].is_set()
        assert not controller.interruption_events[generation_id].is_set()

        assert controller.generation_id == generation_id

    finally:
        for waiter in (short_waiter, long_waiter):
            if not waiter.done():
                waiter.cancel()

        await asyncio.gather(
            short_waiter,
            long_waiter,
            return_exceptions=True
        )

@pytest.mark.asyncio
async def test_cancelling_one_delivery_waiter_does_not_affect_another():
    controller = InterruptionController()

    generation_id = await controller.start_generation()

    cancelled_waiter = asyncio.create_task(
        controller.wait_for_delivery(
            generation_id,
            timeout=5
        )
    )

    remaining_waiter = asyncio.create_task(
        controller.wait_for_delivery(
            generation_id,
            timeout=5
        )
    )

    try:
        await asyncio.sleep(0)

        assert not cancelled_waiter.done()
        assert not remaining_waiter.done()

        cancelled_waiter.cancel()

        with pytest.raises(asyncio.CancelledError):
            await asyncio.wait_for(
                cancelled_waiter,
                timeout=0.5
            )

        assert cancelled_waiter.cancelled()
        assert not remaining_waiter.done()

        assert not controller.delivery_events[generation_id].is_set()
        assert not controller.interruption_events[generation_id].is_set()

        assert controller.generation_id == generation_id

        delivered = await controller.mark_generation_delivered(
            generation_id
        )

        assert delivered is True

        remaining_result = await asyncio.wait_for(
            remaining_waiter,
            timeout=0.5
        )

        assert remaining_result is True

        assert controller.delivery_events[generation_id].is_set()
        assert not controller.interruption_events[generation_id].is_set()

        assert controller.generation_id == generation_id

    finally:
        for waiter in (cancelled_waiter, remaining_waiter):
            if not waiter.done():
                waiter.cancel()

        await asyncio.gather(
            cancelled_waiter,
            remaining_waiter,
            return_exceptions=True
        )

@pytest.mark.asyncio
async def test_cancelling_only_delivery_waiter_preserves_generation():
    controller = InterruptionController()

    generation_id = await controller.start_generation()

    waiter = asyncio.create_task(
        controller.wait_for_delivery(
            generation_id,
            timeout=5
        )
    )

    try:
        await asyncio.sleep(0)

        assert not waiter.done()

        assert not controller.delivery_events[generation_id].is_set()
        assert not controller.interruption_events[generation_id].is_set()

        waiter.cancel()

        with pytest.raises(asyncio.CancelledError):
            await asyncio.wait_for(
                waiter,
                timeout=0.5
            )

        assert waiter.cancelled()

        assert controller.generation_id == generation_id

        assert not controller.delivery_events[generation_id].is_set()
        assert not controller.interruption_events[generation_id].is_set()

        delivered = await controller.mark_generation_delivered(
            generation_id
        )

        assert delivered is True

        completed = await controller.wait_for_delivery(
            generation_id,
            timeout=0.1
        )

        assert completed is True

        assert controller.delivery_events[generation_id].is_set()
        assert not controller.interruption_events[generation_id].is_set()

        assert controller.generation_id == generation_id

    finally:
        if not waiter.done():
            waiter.cancel()

        await asyncio.gather(
            waiter,
            return_exceptions=True
        )

@pytest.mark.asyncio
async def test_cancelled_delivery_waiter_does_not_block_later_interruption():
    controller = InterruptionController()

    generation_id = await controller.start_generation()

    waiter = asyncio.create_task(
        controller.wait_for_delivery(
            generation_id,
            timeout=5
        )
    )

    try:
        await asyncio.sleep(0)

        assert not waiter.done()

        assert not controller.delivery_events[generation_id].is_set()
        assert not controller.interruption_events[generation_id].is_set()

        waiter.cancel()

        with pytest.raises(asyncio.CancelledError):
            await asyncio.wait_for(
                waiter,
                timeout=0.5
            )

        assert waiter.cancelled()

        assert controller.generation_id == generation_id

        interrupted_generation_id = await controller.interrupt()

        assert interrupted_generation_id == generation_id + 1

        assert controller.interruption_events[generation_id].is_set()
        assert not controller.delivery_events[generation_id].is_set()

        completed = await asyncio.wait_for(
            controller.wait_for_delivery(
                generation_id,
                timeout=5
            ),
            timeout=0.5
        )

        assert completed is False

        assert controller.generation_id == interrupted_generation_id

    finally:
        if not waiter.done():
            waiter.cancel()

        await asyncio.gather(
            waiter,
            return_exceptions=True
        )

@pytest.mark.asyncio
async def test_old_interruption_does_not_affect_recovery_generation_events():
    controller = InterruptionController()

    old_generation_id = await controller.start_generation()

    assert not controller.delivery_events[old_generation_id].is_set()
    assert not controller.interruption_events[old_generation_id].is_set()

    interrupted_generation_id = await controller.interrupt()

    assert interrupted_generation_id == old_generation_id + 1

    assert controller.interruption_events[old_generation_id].is_set()
    assert not controller.delivery_events[old_generation_id].is_set()

    recovery_generation_id = await controller.start_generation()

    assert recovery_generation_id == interrupted_generation_id + 1

    assert not controller.delivery_events[recovery_generation_id].is_set()
    assert not controller.interruption_events[recovery_generation_id].is_set()

    old_completed = await controller.wait_for_delivery(
        old_generation_id,
        timeout=0.1
    )

    assert old_completed is False

    assert not controller.delivery_events[recovery_generation_id].is_set()
    assert not controller.interruption_events[recovery_generation_id].is_set()

    recovery_delivered = await controller.mark_generation_delivered(
        recovery_generation_id
    )

    assert recovery_delivered is True

    recovery_completed = await controller.wait_for_delivery(
        recovery_generation_id,
        timeout=0.1
    )

    assert recovery_completed is True

    assert controller.interruption_events[old_generation_id].is_set()
    assert not controller.delivery_events[old_generation_id].is_set()

    assert controller.delivery_events[recovery_generation_id].is_set()
    assert not controller.interruption_events[recovery_generation_id].is_set()

    assert controller.generation_id == recovery_generation_id

@pytest.mark.asyncio
async def test_old_interruption_does_not_wake_recovery_delivery_waiter():
    controller = InterruptionController()

    old_generation_id = await controller.start_generation()

    interrupted_generation_id = await controller.interrupt()

    assert interrupted_generation_id == old_generation_id + 1

    recovery_generation_id = await controller.start_generation()

    assert recovery_generation_id == interrupted_generation_id + 1

    old_waiter = asyncio.create_task(
        controller.wait_for_delivery(
            old_generation_id,
            timeout=5
        )
    )

    recovery_waiter = asyncio.create_task(
        controller.wait_for_delivery(
            recovery_generation_id,
            timeout=5
        )
    )

    try:
        old_result = await asyncio.wait_for(
            old_waiter,
            timeout=0.5
        )

        assert old_result is False

        assert not recovery_waiter.done()

        assert controller.interruption_events[old_generation_id].is_set()
        assert not controller.delivery_events[old_generation_id].is_set()

        assert not controller.interruption_events[recovery_generation_id].is_set()
        assert not controller.delivery_events[recovery_generation_id].is_set()

        delivered = await controller.mark_generation_delivered(
            recovery_generation_id
        )

        assert delivered is True

        recovery_result = await asyncio.wait_for(
            recovery_waiter,
            timeout=0.5
        )

        assert recovery_result is True

        assert controller.interruption_events[old_generation_id].is_set()
        assert not controller.delivery_events[old_generation_id].is_set()

        assert not controller.interruption_events[recovery_generation_id].is_set()
        assert controller.delivery_events[recovery_generation_id].is_set()

        assert controller.generation_id == recovery_generation_id

    finally:
        for waiter in (old_waiter, recovery_waiter):
            if not waiter.done():
                waiter.cancel()

        await asyncio.gather(
            old_waiter,
            recovery_waiter,
            return_exceptions=True
        )

@pytest.mark.asyncio
async def test_pending_old_delivery_waiter_does_not_interfere_with_recovery():
    controller = InterruptionController()

    old_generation_id = await controller.start_generation()

    old_waiter = asyncio.create_task(
        controller.wait_for_delivery(
            old_generation_id,
            timeout=5
        )
    )

    recovery_waiter = None

    try:
        await asyncio.sleep(0)

        assert not old_waiter.done()

        assert not controller.delivery_events[old_generation_id].is_set()
        assert not controller.interruption_events[old_generation_id].is_set()

        interrupted_generation_id = await controller.interrupt()

        assert interrupted_generation_id == old_generation_id + 1

        recovery_generation_id = await controller.start_generation()

        assert recovery_generation_id == interrupted_generation_id + 1

        recovery_waiter = asyncio.create_task(
            controller.wait_for_delivery(
                recovery_generation_id,
                timeout=5
            )
        )

        await asyncio.sleep(0)

        assert not recovery_waiter.done()

        old_result = await asyncio.wait_for(
            old_waiter,
            timeout=0.5
        )

        assert old_result is False

        assert not recovery_waiter.done()

        assert controller.interruption_events[old_generation_id].is_set()
        assert not controller.delivery_events[old_generation_id].is_set()

        assert not controller.interruption_events[recovery_generation_id].is_set()
        assert not controller.delivery_events[recovery_generation_id].is_set()

        delivered = await controller.mark_generation_delivered(
            recovery_generation_id
        )

        assert delivered is True

        recovery_result = await asyncio.wait_for(
            recovery_waiter,
            timeout=0.5
        )

        assert recovery_result is True

        assert controller.interruption_events[old_generation_id].is_set()
        assert not controller.delivery_events[old_generation_id].is_set()

        assert not controller.interruption_events[recovery_generation_id].is_set()
        assert controller.delivery_events[recovery_generation_id].is_set()

        assert controller.generation_id == recovery_generation_id

    finally:
        waiters = [old_waiter]

        if recovery_waiter is not None:
            waiters.append(recovery_waiter)

        for waiter in waiters:
            if not waiter.done():
                waiter.cancel()

        await asyncio.gather(
            *waiters,
            return_exceptions=True
        )

@pytest.mark.asyncio
async def test_multiple_interruption_recovery_cycles_preserve_generation_isolation():
    controller = InterruptionController()

    first_generation_id = await controller.start_generation()

    first_interrupted_id = await controller.interrupt()

    assert first_interrupted_id == first_generation_id + 1

    second_generation_id = await controller.start_generation()

    assert second_generation_id == first_interrupted_id + 1

    second_interrupted_id = await controller.interrupt()

    assert second_interrupted_id == second_generation_id + 1

    third_generation_id = await controller.start_generation()

    assert third_generation_id == second_interrupted_id + 1

    assert controller.generation_id == third_generation_id

    for generation_id in (
        first_generation_id,
        second_generation_id
    ):
        assert controller.interruption_events[generation_id].is_set()
        assert not controller.delivery_events[generation_id].is_set()

        completed = await controller.wait_for_delivery(
            generation_id,
            timeout=0.1
        )

        assert completed is False

    assert not controller.interruption_events[third_generation_id].is_set()
    assert not controller.delivery_events[third_generation_id].is_set()

    delivered = await controller.mark_generation_delivered(
        third_generation_id
    )

    assert delivered is True

    completed = await controller.wait_for_delivery(
        third_generation_id,
        timeout=0.1
    )

    assert completed is True

    assert controller.delivery_events[third_generation_id].is_set()
    assert not controller.interruption_events[third_generation_id].is_set()

    for generation_id in (
        first_generation_id,
        second_generation_id
    ):
        assert controller.interruption_events[generation_id].is_set()
        assert not controller.delivery_events[generation_id].is_set()

    assert controller.generation_id == third_generation_id

@pytest.mark.asyncio
async def test_multiple_interrupted_waiters_do_not_affect_latest_recovery():
    controller = InterruptionController()

    first_generation_id = await controller.start_generation()

    first_waiter = asyncio.create_task(
        controller.wait_for_delivery(
            first_generation_id,
            timeout=5
        )
    )

    second_waiter = None
    third_waiter = None

    try:
        await asyncio.sleep(0)

        assert not first_waiter.done()

        first_interrupted_id = await controller.interrupt()

        assert first_interrupted_id == first_generation_id + 1

        second_generation_id = await controller.start_generation()

        assert second_generation_id == first_interrupted_id + 1

        second_waiter = asyncio.create_task(
            controller.wait_for_delivery(
                second_generation_id,
                timeout=5
            )
        )

        await asyncio.sleep(0)

        assert not second_waiter.done()

        second_interrupted_id = await controller.interrupt()

        assert second_interrupted_id == second_generation_id + 1

        third_generation_id = await controller.start_generation()

        assert third_generation_id == second_interrupted_id + 1

        third_waiter = asyncio.create_task(
            controller.wait_for_delivery(
                third_generation_id,
                timeout=5
            )
        )

        await asyncio.sleep(0)

        assert not third_waiter.done()

        old_results = await asyncio.wait_for(
            asyncio.gather(
                first_waiter,
                second_waiter
            ),
            timeout=0.5
        )

        assert old_results == [False, False]

        assert not third_waiter.done()

        for generation_id in (
            first_generation_id,
            second_generation_id
        ):
            assert controller.interruption_events[generation_id].is_set()
            assert not controller.delivery_events[generation_id].is_set()

        assert not controller.interruption_events[third_generation_id].is_set()
        assert not controller.delivery_events[third_generation_id].is_set()

        delivered = await controller.mark_generation_delivered(
            third_generation_id
        )

        assert delivered is True

        third_result = await asyncio.wait_for(
            third_waiter,
            timeout=0.5
        )

        assert third_result is True

        assert controller.delivery_events[third_generation_id].is_set()
        assert not controller.interruption_events[third_generation_id].is_set()

        assert controller.generation_id == third_generation_id

    finally:
        waiters = [first_waiter]

        if second_waiter is not None:
            waiters.append(second_waiter)

        if third_waiter is not None:
            waiters.append(third_waiter)

        for waiter in waiters:
            if not waiter.done():
                waiter.cancel()

        await asyncio.gather(
            *waiters,
            return_exceptions=True
        )
