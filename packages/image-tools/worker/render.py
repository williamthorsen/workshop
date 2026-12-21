"""Renders the jobs of one thor-image worker request with mflux.

Reads one request as JSON on stdin: the mflux pipeline class of the variant (txt2img or edit) as module:Class, the
Hugging Face repository from which mflux resolves the model's config, the steps and guidance, the reference images, and
the jobs. Loads the pipeline once, renders and saves each job, and writes one JSON event per line to stdout: started,
then rendered per job, or failed for the job that raised. Everything else, mflux's own output included, goes to stderr.
thor-image has validated the request, so the worker does not.
"""

import contextlib
import importlib
import importlib.metadata
import json
import sys
import traceback

EVENTS = sys.stdout


def main() -> int:
    """Renders every job of the request on stdin, returning the process's exit code."""
    request = json.load(sys.stdin)
    emit({"event": "started", "mfluxVersion": importlib.metadata.version("mflux")})
    with contextlib.redirect_stdout(sys.stderr):
        render = load_renderer(request)
    for index, job in enumerate(request["jobs"]):
        try:
            with contextlib.redirect_stdout(sys.stderr):
                image = render(job)
                image.save(path=job["output"], overwrite=True)
        except Exception as error:  # noqa: BLE001 -- every failure is reported as the job's event.
            traceback.print_exc(file=sys.stderr)
            emit({"event": "failed", "index": index, "message": str(error) or type(error).__name__})
            return 1
        emit({"event": "rendered", "index": index, "width": image.width, "height": image.height, "steps": image.steps})
    return 0


def emit(event: dict) -> None:
    """Writes one event line to the event stream."""
    EVENTS.write(json.dumps(event) + "\n")
    EVENTS.flush()


def load_renderer(request: dict):
    """Loads the request's pipeline once and returns a function that renders one job with it."""
    from mflux.models.common.config.model_config import ModelConfig

    module_name, class_name = request["pipeline"].split(":")
    pipeline = getattr(importlib.import_module(module_name), class_name)
    model = pipeline(model_config=ModelConfig.from_name(request["modelName"]))
    settings = {"num_inference_steps": request["steps"], "guidance": request["guidance"]}
    if request["variant"] == "edit":
        settings["image_paths"] = request["references"]
    return lambda job: model.generate_image(
        seed=job["seed"],
        prompt=job["prompt"],
        negative_prompt=job["negativePrompt"],
        width=job["width"],
        height=job["height"],
        **settings,
    )


if __name__ == "__main__":
    sys.exit(main())
