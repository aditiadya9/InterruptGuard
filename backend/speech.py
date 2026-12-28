import asyncio
import base64
import shutil
import subprocess
import uuid
from pathlib import Path


class WindowsSpeechGenerator:
    def __init__(self, voice="Microsoft Zira Desktop"):
        self.voice = voice

        self.powershell = shutil.which("powershell.exe")

        if self.powershell is None:
            raise RuntimeError("Windows PowerShell was not found.")

        self.output_dir = (
            Path(__file__).resolve().parent / "generated_audio"
        )

        self.output_dir.mkdir(parents=True, exist_ok=True)

    async def synthesize(self, text, generation_id):
        if not isinstance(text, str) or not text.strip():
            raise ValueError("Speech text cannot be empty.")

        filename = (
            f"generation_{generation_id}_{uuid.uuid4().hex}.wav"
        )

        output_path = self.output_dir / filename

        encoded_text = base64.b64encode(
            text.encode("utf-8")
        ).decode("ascii")

        safe_output_path = str(output_path).replace("'", "''")
        safe_voice = self.voice.replace("'", "''")

        script = f"""
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Speech

$text = [System.Text.Encoding]::UTF8.GetString(
    [System.Convert]::FromBase64String('{encoded_text}')
)

$outputPath = '{safe_output_path}'
$voiceName = '{safe_voice}'

$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer

try {{
    $synth.SelectVoice($voiceName)
    $synth.SetOutputToWaveFile($outputPath)
    $synth.Speak($text)
}}
finally {{
    $synth.SetOutputToNull()
    $synth.Dispose()
}}
"""

        encoded_script = base64.b64encode(
            script.encode("utf-16le")
        ).decode("ascii")

        process = None
        communication_task = None

        try:
            process = subprocess.Popen(
                [
                    self.powershell,
                    "-NoProfile",
                    "-NonInteractive",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-EncodedCommand",
                    encoded_script
                ],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE
            )

            communication_task = asyncio.create_task(
                asyncio.to_thread(process.communicate)
            )

            stdout, stderr = await asyncio.shield(
                communication_task
            )

            if process.returncode != 0:
                error = stderr.decode(
                    "utf-8", errors="replace"
                ).strip()

                raise RuntimeError(
                    f"Speech generation failed: {error}"
                )

            if (
                not output_path.exists()
                or output_path.stat().st_size == 0
            ):
                raise RuntimeError(
                    "Speech generation produced no audio file."
                )

            return filename

        except asyncio.CancelledError:
            async def cleanup_process():
                if process is None or process.poll() is not None:
                    return

                try:
                    process.terminate()
                except ProcessLookupError:
                    pass

                if communication_task is not None:
                    try:
                        await asyncio.wait_for(
                            asyncio.shield(communication_task),
                            timeout=2
                        )
                    except asyncio.TimeoutError:
                        try:
                            process.kill()
                        except ProcessLookupError:
                            pass

                        await asyncio.shield(communication_task)

            cleanup_task = asyncio.create_task(cleanup_process())

            while not cleanup_task.done():
                try:
                    await asyncio.shield(cleanup_task)
                except asyncio.CancelledError:
                    continue

            await cleanup_task
            output_path.unlink(missing_ok=True)
            raise

        finally:
            if process is not None and process.poll() is not None:
                if (
                    process.returncode != 0
                    or not output_path.exists()
                    or output_path.stat().st_size == 0
                ):
                    output_path.unlink(missing_ok=True)
