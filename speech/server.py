"""Opensky's local speech server: Parakeet hears, Qwen3-TTS speaks.

Runs only on this Mac and only answers Opensky. It keeps no recording, writes
no log and opens no network connection after the models are loaded. It speaks
the OpenAI format that Opensky already uses for a speech server.

    speech/start.sh
"""

import argparse, email.parser, io, json, os, tempfile, time, wave
from http.server import BaseHTTPRequestHandler, HTTPServer

HEAR = "mlx-community/parakeet-tdt-0.6b-v3"
SPEAK = "mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit"
# Exact versions that were tested with Opensky.
REVISIONS = {
    HEAR: "ed2b7e8c15f9aaa0b5772e2efb986255eaef7e15",
    SPEAK: "049ef77fe8816b536193c0c25f9a214d17921282",
}
MAX_AUDIO = 8 * 1024 * 1024  # About four minutes of 16 kHz speech.
MAX_TEXT = 1000
VOICES = {"serena", "vivian", "uncle_fu", "ryan", "aiden", "ono_anna", "sohee", "eric", "dylan"}
LANGUAGES = {"auto", "german", "english"}


def wav_bytes(audio, rate):
    import numpy as np

    samples = np.clip(np.asarray(audio, dtype=np.float32).reshape(-1), -1, 1)
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(int(rate))
        out.writeframes((samples * 32767).astype("<i2").tobytes())
    return buffer.getvalue()


def form_fields(content_type, body):
    """The parts of a multipart form, by name."""
    if not content_type.startswith("multipart/form-data"):
        raise ValueError("form")
    message = email.parser.BytesParser().parsebytes(
        b"Content-Type: " + content_type.encode() + b"\r\n\r\n" + body
    )
    if not message.is_multipart():
        raise ValueError("form")
    return {
        part.get_param("name", header="content-disposition"): part.get_payload(decode=True)
        for part in message.get_payload()
    }


class Speech:
    def __init__(self, hear_folder, speak_folder):
        from mlx_audio.stt.utils import load
        from mlx_audio.tts.utils import load_model

        self.ear = load(hear_folder)
        self.voice = load_model(speak_folder)
        # A private folder for the moment a recording is read.
        self.scratch = tempfile.mkdtemp(prefix="opensky-speech-")
        os.chmod(self.scratch, 0o700)

    def hear(self, audio):
        fd, path = tempfile.mkstemp(suffix=".wav", dir=self.scratch)
        try:
            with os.fdopen(fd, "wb") as file:
                file.write(audio)
            return self.ear.generate(path).text.strip()
        finally:
            os.remove(path)

    def speak(self, text, voice, language, interval):
        for result in self.voice.generate(
            text=text, voice=voice, lang_code=language, stream=True, streaming_interval=interval
        ):
            if result.audio.size:
                yield wav_bytes(result.audio, result.sample_rate)


def handler(speech, port):
    hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}

    class Handler(BaseHTTPRequestHandler):
        timeout = 30  # One request at a time, so nobody may hold the line.

        def log_message(self, *args):
            pass  # A log line could contain what someone said.

        def reply(self, status, data):
            raw = json.dumps(data).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def allowed(self):
            # Web pages can reach local ports. They always send an Origin, and
            # a renamed address shows up in Host.
            return self.headers.get("Host") in hosts and not self.headers.get("Origin")

        def body(self, limit):
            size = int(self.headers.get("Content-Length", ""))
            if not 0 < size <= limit:
                raise ValueError("size")
            return self.rfile.read(size)

        def do_GET(self):
            if not self.allowed() or self.path != "/v1/models":
                return self.reply(404, {})
            self.reply(200, {"data": [{"id": HEAR}, {"id": SPEAK}]})

        def do_POST(self):
            if not self.allowed():
                return self.reply(404, {})
            try:
                if self.path == "/v1/audio/transcriptions":
                    return self.transcribe()
                if self.path == "/v1/audio/speech":
                    return self.speak()
            except ValueError:
                return self.reply(400, {"error": "Unusable request."})
            self.reply(404, {})

        def transcribe(self):
            fields = form_fields(self.headers.get("Content-Type", ""), self.body(MAX_AUDIO + 4096))
            audio = fields.get("file") or b""
            if (fields.get("model") or b"").decode() != HEAR:
                raise ValueError("model")
            if not 44 < len(audio) <= MAX_AUDIO or audio[:4] != b"RIFF" or audio[8:12] != b"WAVE":
                raise ValueError("file")
            started = time.perf_counter()
            text = speech.hear(audio)
            self.reply(200, {"text": text, "ms": round((time.perf_counter() - started) * 1000)})

        def speak(self):
            if self.headers.get("Content-Type") != "application/json":
                raise ValueError("type")
            body = json.loads(self.body(16 * 1024))
            if not isinstance(body, dict) or body.get("model") != SPEAK:
                raise ValueError("model")
            text, voice = body.get("input"), body.get("voice", "serena")
            language = body.get("lang_code", "auto")
            interval = body.get("streaming_interval", 0.5)
            if not isinstance(text, str) or not 0 < len(text.strip()) <= MAX_TEXT:
                raise ValueError("input")
            if voice not in VOICES or language not in LANGUAGES or body.get("response_format", "wav") != "wav":
                raise ValueError("voice")
            if not isinstance(interval, (int, float)) or not 0.25 <= interval <= 4:
                raise ValueError("interval")
            # Each piece is a complete WAV file, sent as soon as it is made.
            # HTTP/1.0 ends the reply by closing, so no length is needed.
            self.send_response(200)
            self.send_header("Content-Type", "audio/wav")
            self.end_headers()
            try:
                for piece in speech.speak(text, voice, language, float(interval)):
                    self.wfile.write(piece)
                    self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError):
                pass  # Opensky stopped listening, for example after Esc.

    return Handler


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--hear", required=True, help="folder with the Parakeet model")
    parser.add_argument("--speak", required=True, help="folder with the Qwen3-TTS model")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    speech = Speech(os.path.expanduser(args.hear), os.path.expanduser(args.speak))
    # An MLX model belongs to the thread that loaded it, so use only this one.
    server = HTTPServer(("127.0.0.1", args.port), handler(speech, args.port))
    # Warm up before saying it's ready.
    warm = wav_bytes([0.0] * 16000, 16000)
    speech.hear(warm)
    for _ in speech.speak("Bereit.", "serena", "german", 0.5):
        pass
    print(f"Speech is ready on port {args.port}. Press Control-C to stop it.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
