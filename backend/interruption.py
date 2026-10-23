
import asyncio


class InterruptionController:
    def __init__(self):
        self.generation_id = 0

        self.lock = asyncio.Lock()

        self.accepted_results = []
        
        self.result_published = asyncio.Event()
        
        self.generation_events = {}
        
        self.delivery_events = {}
        
        self.interruption_events = {}


    async def start_generation(self):
        async with self.lock:
            self.generation_id += 1

            current_id = self.generation_id
            
            self.generation_events[current_id] = asyncio.Event()
            
            self.delivery_events[current_id] = asyncio.Event()
            
            self.interruption_events[current_id] = asyncio.Event()


            print(f"Generation {current_id} started")

            return current_id

    
    async def interrupt(self):
        async with self.lock:
            previous_id = self.generation_id

            self.generation_id += 1

            interruption_event = self.interruption_events.get(previous_id)

            if interruption_event is not None:
                interruption_event.set()

            print(
                f"Interruption detected. Current generation "
                f"is now {self.generation_id}"
            )

            return self.generation_id


    async def is_valid(self, generation_id):
        async with self.lock:
            return generation_id == self.generation_id

    async def publish_result(self, generation_id, result):

        async with self.lock:

            if generation_id != self.generation_id:
                print(
                    f"REJECTED: Generation {generation_id} "
                    "is obsolete."
                )
                return False

            self.accepted_results.append({
                "generation_id": generation_id,
                "result": result
            })
            
            self.result_published.set()
            
            self.generation_events[generation_id].set()



            print(
                f"ACCEPTED: Generation {generation_id}: {result}"
            )

            return True

    
    async def mark_generation_delivered(self, generation_id):
        
        async with self.lock:
            if generation_id != self.generation_id:
                print(
                    f"Delivery rejected for obsolete Generation "
                    f"{generation_id}."
                )
                return False

            event = self.delivery_events.get(generation_id)

            if event is None:
                raise ValueError(
                    f"Unknown generation ID: {generation_id}"
                )

            event.set()

            print(f"Generation {generation_id} outbound delivery completed.")
            return True

    
    async def wait_for_generation(self, generation_id, timeout=5):
        
        event = self.generation_events.get(generation_id)

        if event is None:
            raise ValueError(
                f"Unknown generation ID: {generation_id}"
            )

        try:
            await asyncio.wait_for(
                event.wait(),
                timeout=timeout
            )

            return True

        except asyncio.TimeoutError:
            return False

    
    
    async def wait_for_delivery(self, generation_id, timeout=5):
        
        delivery_event = self.delivery_events.get(generation_id)

        if delivery_event is None:
            raise ValueError(
                f"Unknown generation ID: {generation_id}"
            )

        interruption_event = self.interruption_events.get(generation_id)

        if interruption_event is None:
            raise ValueError(
                f"Unknown generation ID: {generation_id}"
            )

        if delivery_event.is_set():
            return True

        if interruption_event.is_set():
            return False

        delivery_task = asyncio.create_task(
            delivery_event.wait()
        )

        interruption_task = asyncio.create_task(
            interruption_event.wait()
        )

        try:
            done, pending = await asyncio.wait(
                {
                    delivery_task,
                    interruption_task
                },
                timeout=timeout,
                return_when=asyncio.FIRST_COMPLETED
            )

            if delivery_task in done:
                return True

            return False

        finally:

            for task in (delivery_task, interruption_task):
                if not task.done():
                    task.cancel()

            await asyncio.gather(
                delivery_task,
                interruption_task,
                return_exceptions=True
            )
