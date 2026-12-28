import asyncio
from unittest.mock import MagicMock, patch

import pytest

from speech import WindowsSpeechGenerator


@pytest.mark.asyncio
async def test_cancellation_handles_process_exit_before_terminate(
    tmp_path
):
    generator = WindowsSpeechGenerator.__new__(
        WindowsSpeechGenerator
    )
    generator.voice = "Microsoft Zira Desktop"
    generator.powershell = "powershell.exe"
    generator.output_dir = tmp_path

    process = MagicMock()
    process.poll.return_value = None
    process.returncode = 0

    communication_started = asyncio.Event()
    communication_finished = asyncio.Event()

    async def fake_thread_call(function):
        communication_started.set()
        await communication_finished.wait()
        return b"", b""

    def fake_terminate():
        communication_finished.set()
        process.returncode = 0
        raise ProcessLookupError

    process.terminate.side_effect = fake_terminate

    with patch(
        "speech.subprocess.Popen",
        return_value=process
    ), patch(
        "speech.asyncio.to_thread",
        side_effect=fake_thread_call
    ):
        task = asyncio.create_task(
            generator.synthesize("Test speech", 1)
        )

        await communication_started.wait()
        task.cancel()

        with pytest.raises(asyncio.CancelledError):
            await task

    process.terminate.assert_called_once()
    assert list(tmp_path.glob("*.wav")) == []

@pytest.mark.asyncio
async def test_cancellation_kills_process_after_terminate_timeout(
    tmp_path
):
    generator = WindowsSpeechGenerator.__new__(
        WindowsSpeechGenerator
    )
    generator.voice = "Microsoft Zira Desktop"
    generator.powershell = "powershell.exe"
    generator.output_dir = tmp_path

    process = MagicMock()
    process.poll.return_value = None
    process.returncode = None

    communication_started = asyncio.Event()
    communication_finished = asyncio.Event()

    async def fake_thread_call(function):
        communication_started.set()
        await communication_finished.wait()
        return b"", b""

    def fake_kill():
        process.returncode = -9
        communication_finished.set()

    process.kill.side_effect = fake_kill

    with patch(
        "speech.subprocess.Popen",
        return_value=process
    ), patch(
        "speech.asyncio.to_thread",
        side_effect=fake_thread_call
    ), patch(
        "speech.asyncio.wait_for",
        side_effect=asyncio.TimeoutError
    ):
        task = asyncio.create_task(
            generator.synthesize("Test speech", 2)
        )

        await communication_started.wait()
        task.cancel()

        with pytest.raises(asyncio.CancelledError):
            await task

    process.terminate.assert_called_once()
    process.kill.assert_called_once()
    assert list(tmp_path.glob("*.wav")) == []

@pytest.mark.asyncio
async def test_repeated_cancellation_does_not_skip_process_cleanup(
    tmp_path
):
    generator = WindowsSpeechGenerator.__new__(
        WindowsSpeechGenerator
    )
    generator.voice = "Microsoft Zira Desktop"
    generator.powershell = "powershell.exe"
    generator.output_dir = tmp_path

    process = MagicMock()
    process.poll.return_value = None
    process.returncode = None

    communication_started = asyncio.Event()
    cleanup_wait_started = asyncio.Event()
    communication_finished = asyncio.Event()

    async def fake_thread_call(function):
        communication_started.set()
        await communication_finished.wait()
        return b"", b""

    cleanup_release = asyncio.Event()

    async def fake_wait_for(awaitable, timeout):
        cleanup_wait_started.set()
        await cleanup_release.wait()
        raise asyncio.TimeoutError

    def fake_kill():
        process.returncode = -9
        communication_finished.set()

    process.kill.side_effect = fake_kill

    with patch(
        "speech.subprocess.Popen",
        return_value=process
    ), patch(
        "speech.asyncio.to_thread",
        side_effect=fake_thread_call
    ), patch(
        "speech.asyncio.wait_for",
        side_effect=fake_wait_for
    ):
        task = asyncio.create_task(
            generator.synthesize("Test speech", 3)
        )

        await communication_started.wait()
        task.cancel()
        await cleanup_wait_started.wait()
        task.cancel()
        cleanup_release.set()

        with pytest.raises(asyncio.CancelledError):
            await task

    process.kill.assert_called_once()
    assert list(tmp_path.glob("*.wav")) == []
