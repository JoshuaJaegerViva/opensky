"""Sage as System 1: one picture and a list of controls in, one pick out.

Runs only on this Mac and only answers Opensky. It never saves a picture, opens
a network connection or runs anything it is sent.

    system1/start.sh
"""
import argparse, base64, hashlib, io, json, pathlib, re, sys, time, types
from http.server import BaseHTTPRequestHandler, HTTPServer

MAX_BODY = 12 * 1024 * 1024
MAX_OPTIONS = 64
# Sage ships its own prompt code. Only this reviewed version is ever run.
PROMPT_SHA256 = "c8cf07d4e8532a6a3e40becd48189dace70980b67f51248fce304118fd1961b3"


def load(folder, side):
    import intern_decision_mlx as idm
    from mlx_vlm.models.qwen3_5 import language

    source = (folder / "inference.py").read_bytes()
    if hashlib.sha256(source).hexdigest() != PROMPT_SHA256:
        sys.exit("This isn't the version of Sage that Opensky was tested with.")
    # The prompt half needs no PyTorch. Leave the rest out.
    text = source.decode().split("def _checkpoint_attention_policy")[0]
    text = re.sub(r"^(import torch|from transformers.*|from PIL.*)$", "", text, flags=re.M)
    reference = types.ModuleType("sage_reference")
    sys.modules["sage_reference"] = reference
    exec(compile(text, "sage_reference", "exec"), reference.__dict__)
    idm._ref = reference
    idm._check_prompt_code = lambda path: None
    # Sage reads its whole input both ways. MLX assumes one way, which cost it
    # a third of its correct picks in our test.
    language._create_qwen3_5_attention_mask = lambda hidden, cache: None
    return idm.Decider(model=str(folder), max_side=side, image_root=None)


def request_for(body):
    """Checks one request and turns it into Sage's format."""
    step, image, options = (body.get(k) for k in ("step", "image", "options"))
    if not isinstance(step, str) or not 0 < len(step) <= 160:
        raise ValueError("step")
    if not isinstance(image, str) or not re.match(r"data:image/(?:jpeg|png);base64,", image):
        raise ValueError("image")
    if (
        not isinstance(options, list)
        or not 0 < len(options) <= MAX_OPTIONS
        or not all(isinstance(o, str) and 0 < len(o) <= 200 for o in options)
    ):
        raise ValueError("options")
    criteria = {str(i): text for i, text in enumerate(options)}
    criteria["none"] = "No visible control fits the step"
    return {
        "state": {"step": step},
        "images": [image],
        "questions": {
            "next_click": {
                "type": "choice",
                "instructions": "Which control must be clicked to carry out the step?",
                "criteria": criteria,
            }
        },
    }


def handler(decider, port):
    hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}

    class Handler(BaseHTTPRequestHandler):
        timeout = 10  # One request at a time, so nobody may hold the line.

        def log_message(self, *args):
            pass  # A log line could contain what is on the screen.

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

        def do_GET(self):
            if not self.allowed() or self.path != "/health":
                return self.reply(404, {})
            self.reply(200, {"status": "ok"})

        def do_POST(self):
            if not self.allowed() or self.path != "/pick":
                return self.reply(404, {})
            if self.headers.get("Content-Type") != "application/json":
                return self.reply(415, {})
            try:
                size = int(self.headers.get("Content-Length", ""))
                if not 0 < size <= MAX_BODY:
                    raise ValueError("size")
                body = json.loads(self.rfile.read(size))
                if not isinstance(body, dict):
                    raise ValueError("body")
                request = request_for(body)
                started = time.perf_counter()
                answer = decider.predict(request)["answers"]["next_click"]
            except (ValueError, KeyError):
                return self.reply(400, {"error": "Unusable request."})
            choice = answer["choice"]
            self.reply(200, {
                "control": -1 if choice == "none" else int(choice),
                "confidence": answer["confidence"],
                "ms": round((time.perf_counter() - started) * 1000),
            })

    return Handler


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--model", type=pathlib.Path, required=True)
    parser.add_argument("--port", type=int, default=8179)
    parser.add_argument("--side", type=int, default=768, help="longest side of the picture")
    args = parser.parse_args()
    decider = load(args.model.expanduser(), args.side)
    # An MLX model belongs to the thread that loaded it, so use only this one.
    server = HTTPServer(("127.0.0.1", args.port), handler(decider, args.port))
    # Warm up before saying it's ready.
    from PIL import Image
    buffer = io.BytesIO()
    Image.new("RGB", (args.side, args.side * 5 // 8), "white").save(buffer, "PNG")
    blank = "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode()
    decider.predict(request_for({"step": "Open", "image": blank, "options": ['button "Open"']}))
    print(f"Sage is ready on port {args.port}. Press Control-C to stop it.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
