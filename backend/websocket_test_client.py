import asyncio
import json
import websockets

async def main():
    uri = "ws://127.0.0.1:8000/ws"

    async with websockets.connect(uri) as websocket:
        print("Connected to InterruptGuard WebSocket.")

        await websocket.send(json.dumps({
            "type": "start_generation"
        }))

        first_response = json.loads(await websocket.recv())

        print("First start:", first_response)

        assert first_response["type"] == "generation_started"
        assert first_response["generation_id"] == 1

        await asyncio.sleep(1)

        print("\nUSER INTERRUPTS!\n")

        await websocket.send(json.dumps({
            "type": "interrupt"
        }))

        interrupt_response = json.loads(await websocket.recv())

        print("Interruption:", interrupt_response)

        assert interrupt_response["type"] == "interruption_acknowledged"
        assert interrupt_response["generation_id"] == 2

        print("\nSTARTING RECOVERY GENERATION...\n")

        await websocket.send(json.dumps({
            "type": "start_generation"
        }))

        recovery_response = json.loads(await websocket.recv())

        print("Recovery start:", recovery_response)

        assert recovery_response["type"] == "generation_started"
        assert recovery_response["generation_id"] == 3
        await asyncio.sleep(4)

        print("\nRecovery test completed.")

if __name__ == "__main__":
    asyncio.run(main())
