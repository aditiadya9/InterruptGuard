import asyncio
import json
from pathlib import Path
from fastapi.staticfiles import StaticFiles
from speech import WindowsSpeechGenerator
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from interruption import InterruptionController
from task_manager import TaskManager
from outbound import OutboundMessageSender
from streaming import stream_ai_response
import anyio


app = FastAPI(
    title="InterruptGuard API",
    description="Real-Time Speech Interruption and Recovery System",
    version="0.1.0"
)

AUDIO_DIR = Path(__file__).resolve().parent / "generated_audio"
AUDIO_DIR.mkdir(parents=True, exist_ok=True)

app.mount(
    "/audio",
    StaticFiles(directory=str(AUDIO_DIR)),
    name="audio"
)

speech_generator = None


def get_speech_generator():
    global speech_generator

    if speech_generator is None:
        speech_generator = WindowsSpeechGenerator()

    return speech_generator

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173"
    ],
    allow_credentials=False,
    allow_methods=["GET"],
    allow_headers=["*"],
)


@app.get("/")
async def root():
    return {
        "project": "InterruptGuard",
        "message": "Backend is running successfully"
    }


@app.get("/health")
async def health_check():
    return {
        "status": "healthy",
        "service": "InterruptGuard Backend"
    }

async def simulated_streaming_ai_response(
    controller,
    generation_id,
    sender
):
    try:
        print(
            f"Streaming AI generation {generation_id} started."
        )

        await stream_ai_response(
            controller,
            generation_id,
            sender,
            speech_generator=get_speech_generator()
        )

        print(
            f"Streaming AI generation {generation_id} finished."
        )

    except asyncio.CancelledError:
        print(
            f"Streaming AI generation {generation_id} cancelled."
        )
        raise

    except Exception as exc:
        import traceback

        print(
            f"ERROR in streaming AI generation {generation_id}: {exc}"
        )
        traceback.print_exc()

        await sender.send_if_generation_current(
            generation_id,
            {
                "type": "error",
                "content": (
                    f"Streaming failed: {type(exc).__name__}: {exc}"
                )
            }
        )

async def simulated_ai_response(controller, generation_id, sender):
    print(f"AI generation {generation_id} started processing...")

    try:
        await asyncio.sleep(3)

        result = "Hello! This is a simulated AI response."

        published = await controller.publish_result(
            generation_id,
            result
        )
        
        if published:
            await sender.send_and_mark_delivered(
                generation_id,
                {
                    "type": "ai_response",
                    "generation_id": generation_id,
                    "content": "Hello! This is a simulated AI response."
                }
            )


        if not published:
            print("Obsolete AI response discarded.")

    except asyncio.CancelledError:
        print(f"AI generation {generation_id} cancelled.")
        raise

@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):

    await websocket.accept()
    
    controller = InterruptionController()
    manager = TaskManager()
    
    completion_tasks = set()
    
    sender = OutboundMessageSender(
        websocket,
        controller
    )
    
    async def send_message(payload):
        
        await sender.send_message(payload)

    async def send_if_generation_current(generation_id, payload):
        
        return await sender.send_if_generation_current(
            generation_id,
            payload
        )

    async def notify_generation_completion(generation_id):
        
        completed = await controller.wait_for_delivery(
            generation_id,
            timeout=5
        )

        await send_message({
            "type": "generation_completion",
            "generation_id": generation_id,
            "completed": completed
        })


    print("WebSocket client connected")

    try:
        while True:
            
            message = await websocket.receive_text()

            print(f"Received from frontend: {message}")

            try:
                data = json.loads(message)
            except json.JSONDecodeError:
                data = None

            if isinstance(data, dict) and data.get("type") == "start_streaming":

                if (
                    manager.active_task is not None
                    and not manager.active_task.done()
                ):
                    await send_message({
                        "type": "error",
                        "content": "An AI generation is already running."
                    })
                    continue

                generation_id = await controller.start_generation()

                manager.start_task(
                    simulated_streaming_ai_response(
                        controller,
                        generation_id,
                        sender
                    )
                )

                await send_message({
                    "type": "generation_started",
                    "generation_id": generation_id
                })

                continue

            if isinstance(data, dict) and data.get("type") == "start_generation":

                if (
                    manager.active_task is not None
                    and not manager.active_task.done()
                ):
                    await send_message({
                        "type": "error",
                        "content": "An AI generation is already running."
                    })
                    continue

                generation_id = await controller.start_generation()

                manager.start_task(
                    simulated_ai_response(controller, generation_id, sender)
                )

                await send_message({
                    "type": "generation_started",
                    "generation_id": generation_id
                })

                continue
            
            if isinstance(data, dict) and data.get("type") == "interrupt":

                print("Interruption command received.")

                new_generation_id = await controller.interrupt()

                active_task = manager.active_task

                if active_task is not None and not active_task.done():
                    active_task.cancel()

                await send_message({
                    "type": "interruption_acknowledged",
                    "generation_id": new_generation_id
                })

                continue

            
            if isinstance(data, dict) and data.get("type") == "wait_for_generation":

                generation_id = data.get("generation_id")

                if (
                    type(generation_id) is not int
                    or generation_id not in controller.generation_events
                ):
                    await send_message({
                        "type": "error",
                        "content": "Invalid or unknown generation ID."
                    })
                    continue

                
                print(f"Waiting for Generation {generation_id} in background...")

                task = asyncio.create_task(
                    notify_generation_completion(generation_id)
                )

                completion_tasks.add(task)

                task.add_done_callback(completion_tasks.discard)

                continue

            await send_message({
                "type": "message",
                "content": f"Backend received: {message}"
            })
    
    except WebSocketDisconnect:
        print("WebSocket disconnected")

    finally:
        with anyio.CancelScope(shield=True):
            pending_completion_tasks = list(completion_tasks)

            for task in pending_completion_tasks:
                if not task.done():
                    task.cancel()

            if pending_completion_tasks:
                await asyncio.gather(
                    *pending_completion_tasks,
                    return_exceptions=True
                )

            print("WebSocket completion tasks cleaned up.")

            active_task = manager.active_task

            if active_task is not None:
                if not active_task.done():
                    active_task.cancel()

                await asyncio.gather(
                    active_task,
                    return_exceptions=True
                )

                print("Active AI generation cleaned up.")
