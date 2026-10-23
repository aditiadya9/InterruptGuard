
import asyncio


class OutboundMessageSender:
   
    def __init__(self, websocket, controller):
        self.websocket = websocket
        self.controller = controller
        self.send_lock = asyncio.Lock()

    async def send_message(self, payload):
        
        async with self.send_lock:
            await self.websocket.send_json(payload)

    async def send_if_generation_current(self, generation_id, payload):
        
        async with self.send_lock:
            async with self.controller.lock:
                if generation_id != self.controller.generation_id:
                    print(
                        f"Skipped outbound message for obsolete "
                        f"Generation {generation_id}."
                    )
                    return False

                await self.websocket.send_json(payload)
                return True

    
    
    async def send_and_mark_delivered(self, generation_id, payload):

        async with self.send_lock:
            async with self.controller.lock:
                if generation_id != self.controller.generation_id:
                    print(
                        f"Skipped delivery for obsolete Generation "
                        f"{generation_id}."
                    )
                    return False

                event = self.controller.delivery_events.get(generation_id)

                if event is None:
                    raise ValueError(
                        f"Unknown generation ID: {generation_id}"
                    )

                await self.websocket.send_json(payload)

                event.set()

                print(
                    f"Generation {generation_id} sent and marked delivered."
                )

                return True
