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

async def stream_ai_response(controller, generation_id, sender):
    async for chunk in simulated_response_stream():
        if not await controller.is_current(generation_id):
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

async def stream_ai_response(controller, generation_id, sender):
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
