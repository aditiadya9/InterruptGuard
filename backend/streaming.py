
import asyncio


async def simulated_response_stream():
    chunks = [
        "Hello!",
        " This is",
        " a simulated",
        " streaming",
        " AI response."
    ]

    for chunk in chunks:
        await asyncio.sleep(0.2)
        yield chunk


async def stream_ai_response(
    controller,
    generation_id,
    sender,
    speech_generator=None
):
    response_parts = []

    async for chunk in simulated_response_stream():
        if not await controller.is_valid(generation_id):
            return

        sent = await sender.send_if_generation_current(
            generation_id,
            {
                "type": "ai_chunk",
                "generation_id": generation_id,
                "content": chunk
            }
        )

        if not sent:
            return

        response_parts.append(chunk)

    if not await controller.is_valid(generation_id):
        return

    if speech_generator is not None:
        complete_text = "".join(response_parts)

        audio_filename = await speech_generator.synthesize(
            complete_text,
            generation_id
        )

        # Speech generation may take time. Recheck before delivery.
        if not await controller.is_valid(generation_id):
            return

        audio_sent = await sender.send_if_generation_current(
            generation_id,
            {
                "type": "audio_response",
                "generation_id": generation_id,
                "audio_url": (
                    "http://127.0.0.1:8000/audio/"
                    f"{audio_filename}"
                )
            }
        )

        if not audio_sent:
            return

    if not await controller.is_valid(generation_id):
        return

    await sender.send_if_generation_current(
        generation_id,
        {
            "type": "stream_complete",
            "generation_id": generation_id
        }
    )
