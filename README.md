# InterruptGuard 

### Real-Time Speech Interruption and Recovery System

InterruptGuard AI is an ongoing project focused on building an interruption-aware, real-time conversational AI system.

In conventional voice AI systems, interrupting an ongoing response can create inconsistencies: queued text-to-speech output may continue playing, obsolete model responses may arrive late, and the application's internal conversation state may no longer reflect what the user actually heard.

**InterruptGuard AI aims to address this problem by making speech interruption and recovery a first-class part of the conversational pipeline.**

## Problem Statement

**Interruption and Recovery**

Stop queued TTS input and local playback promptly, then cancel or fence obsolete model and tool results so they cannot re-enter the conversation. Keep application state consistent with what the user actually heard.

This problem is particularly relevant to:

- Full-duplex conversational AI agents.
- Interactive coaching and tutoring systems.
- Real-time simulations.
- Voice-controlled games.
- Other interactive experiences where users need to interrupt an AI naturally.

## Project Objectives

- Detect user speech and identify interruptions during ongoing AI responses.
- Stop queued text-to-speech input and local audio playback when an interruption occurs.
- Prevent outdated LLM responses and tool results from entering the active conversation.
- Manage asynchronous tasks and cancellation safely.
- Maintain consistency between the conversation state and the audio actually delivered to the user.
- Explore responsive, low-latency conversational interactions.

## Proposed System Workflow

1. **Voice Activity Detection:** Monitor incoming audio and identify speech activity using Silero VAD.
2. **Speech Recognition:** Convert incoming user speech into text using faster-whisper.
3. **Response Generation:** Process recognised input using a locally running language model through Ollama and Qwen2.5.
4. **Text-to-Speech:** Generate audio responses using Piper TTS.
5. **Interruption Handling:** Detect interruptions and stop or clear obsolete speech output.
6. **Recovery and State Management:** Manage pending asynchronous operations and ensure outdated responses cannot overwrite the current conversational state.

*The complete interruption and recovery workflow is an ongoing development goal; individual components and their integration are being developed and tested.*

## 🛠️ Technology Stack

| Component | Technologies |
|---|---|
| Frontend | React, TypeScript |
| Backend | Python, FastAPI |
| Real-time communication | WebSockets, asyncio |
| Voice Activity Detection | Silero VAD |
| Speech Recognition | faster-whisper |
| Local LLM Inference | Ollama, Qwen2.5 |
| Text-to-Speech | Piper TTS |
| Database | SQLite |

## 🚧 Development Status

**Project status: Ongoing / Under Development**

The project is being developed incrementally, starting with the real-time speech processing pipeline and progressing towards reliable interruption and recovery mechanisms.

## Engineering Challenges

Some of the key technical challenges this project aims to explore include:

- Asynchronous task cancellation and lifecycle management.
- Race conditions between user interruptions and pending model responses.
- Preventing stale results from re-entering an active conversation.
- Managing TTS queues and audio playback state.
- Synchronising application state with actual audio delivery.
- Reducing interruption and recovery latency.

## Future Scope

- Robust full-duplex conversational interaction.
- Reliable interruption handling across concurrent operations.
- Improved conversational context recovery.
- Performance benchmarking for interruption response time.
- Application of the system to interactive agents, coaching, simulations and games.

## 👩‍💻 About the Developer

**Aditi Adya**

Computer Science and Engineering undergraduate at Parala Maharaja Engineering College, also pursuing the BS in Data Science and Applications at IIT Madras.

Interested in AI systems, backend engineering, real-time applications, speech technologies and asynchronous system design.

- GitHub: [@aditiadya9](https://github.com/aditiadya9)
- LinkedIn: [Aditi Adya](https://linkedin.com/in/aditi-adya01)

---

*InterruptGuard AI is an independent project under active development. This repository documents its evolving implementation, engineering decisions and progress.*
