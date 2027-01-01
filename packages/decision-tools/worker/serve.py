"""Runs the vendor's MLX server with its memory bounded and its request state length capped.

Usage: serve.py --cache-limit-gib N --memory-limit-gib N --max-state-chars N <shim_mlx.py> [its arguments...]

The vendor's files run unmodified: This script sets MLX's limits, wraps the HTTP handler that the vendor's server
installs, and then runs the vendor's script as `__main__`.
"""

import argparse
import http.server
import io
import json
import runpy
import sys

import mlx.core as mx

GIB = 2**30


def main() -> None:
    """Parses the bounds, applies them, and runs the vendor's script with the remaining arguments."""
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache-limit-gib", type=float, required=True)
    parser.add_argument("--memory-limit-gib", type=float, required=True)
    parser.add_argument("--max-state-chars", type=int, required=True)
    parser.add_argument("script")
    args, script_args = parser.parse_known_args()

    # Bound the cache of freed buffers: Without a limit, MLX keeps a buffer for every prompt length that it has seen
    mx.set_cache_limit(int(args.cache_limit_gib * GIB))
    mx.set_memory_limit(int(args.memory_limit_gib * GIB))
    install_state_guard(args.max_state_chars)

    sys.argv = [args.script, *script_args]
    runpy.run_path(args.script, run_name="__main__")


def install_state_guard(max_state_chars: int) -> None:
    """Makes every `ThreadingHTTPServer` refuse, with a 413, a systemone request whose state exceeds the limit."""
    original_init = http.server.ThreadingHTTPServer.__init__

    def guarded_init(self, server_address, handler_class, *rest, **kwargs):
        original_init(self, server_address, build_guarded_handler(handler_class, max_state_chars), *rest, **kwargs)

    http.server.ThreadingHTTPServer.__init__ = guarded_init


def build_guarded_handler(handler_class, max_state_chars: int):
    """Returns a subclass of `handler_class` whose `do_POST` checks the state's length before the vendor's handler."""

    class GuardedHandler(handler_class):
        def do_POST(self):
            if not self.path.rstrip("/").endswith("/v1/systemone"):
                return super().do_POST()
            length = int(self.headers.get("Content-Length", 0) or 0)
            raw = self.rfile.read(length)
            length_of_state = measure_state(raw)
            if length_of_state is not None and length_of_state > max_state_chars:
                message = f"state of {length_of_state} characters exceeds the limit of {max_state_chars}"
                return send_json(self, 413, {"error": {"code": 413, "message": message}})
            # Replay the consumed body so that the vendor's handler reads it as though it came from the socket
            self.rfile = io.BytesIO(raw)
            return super().do_POST()

    return GuardedHandler


def measure_state(raw: bytes):
    """Returns the state's length in characters, or None when the body is not a JSON object with a state."""
    try:
        body = json.loads(raw or b"{}")
    except ValueError:
        return None
    if not isinstance(body, dict) or "state" not in body:
        return None
    state = body["state"]
    return len(state) if isinstance(state, str) else len(json.dumps(state))


def send_json(handler, code: int, payload: dict) -> None:
    """Writes a JSON response with its length, as the vendor's handler does."""
    data = json.dumps(payload).encode()
    handler.send_response(code)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Content-Length", str(len(data)))
    handler.end_headers()
    handler.wfile.write(data)


if __name__ == "__main__":
    main()
