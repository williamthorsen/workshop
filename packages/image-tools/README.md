<!-- readme-type: cli -->

# @williamthorsen/image-tools

A CLI that renders a subject in named visual styles with open-weight image models, locally on Apple Silicon, writes a contact sheet of each run's images, keeps a chosen image with the spec that reproduces it, prunes the images that were not kept, and renders coded pixel art to PNG sprite strips and CSS; and an agent skill that creates an image to represent an app and embeds it in the app's README.

<!-- section:release-notes --><!-- /section:release-notes -->

## Installation

```bash
pnpm add -g @williamthorsen/image-tools
```

Node 24 or later is required, and is all that `thor-image review`, `thor-image keep`, `thor-image prune`, and `thor-image sprites` need. `thor-image generate` also requires a Mac with Apple Silicon and [uv](https://docs.astral.sh/uv/) (`brew install uv`), which runs [mflux](https://github.com/filipstrand/mflux) on demand. The first run of a model downloads its weights from Hugging Face, which takes tens of gigabytes of disk.

## Usage

```bash
thor-image generate "a lighthouse in a storm" --style oil --style engraving
```

Each style is a prompt template from [`catalogue/styles.yaml`](./catalogue/styles.yaml), into which the subject is placed. Render every style, with two seeds each:

```bash
thor-image generate "a fox in the snow" --style all --seed 1 --seed 2
```

Restyle an existing picture by passing it as a reference image, which routes the run to the model's edit variant:

```bash
thor-image generate "the same scene" --style watercolor --reference ./scene.png
```

Preview the prompts without rendering by adding `--dry-run`. `thor-image generate --help` lists every option and style.

## Output

Each run writes its images to its own directory, `<output-dir>/<timestamp>/<style>-<seed>.png`, and `run.json` beside them. Without `--output-dir` or a spec's `output_dir`, `<output-dir>` is `$XDG_CACHE_HOME/thor-image/<project>`, or `~/.cache/thor-image/<project>` when `XDG_CACHE_HOME` is not an absolute path, where `<project>` is the name of the repository's main checkout, shared by all of its worktrees, or of the working directory outside a repository. `generate` reports the directory of each run. The record states the image-tools version and, per image, the model, its licence, the mflux version, the full prompt, the seed, and the settings, so that any image can be reproduced. `--json` prints the same record on stdout.

## Review

To compare a run's images side by side, write its contact sheet and open it:

```bash
open "$(thor-image review <run-dir>)"
```

`review` writes `review.html` into the run directory and prints its path. The page shows one section per style with its prompt, and labels each image with its style and seed. `thor-image review --help` states its options.

## Keep

To adopt an image, copy it out of its run with the spec that reproduces it:

```bash
thor-image keep <run-dir>/oil-1042.png --to ./assets --name hero
```

`keep` writes `./assets/hero.png` and `./assets/hero.render.yaml`, a [spec file](#spec-files) from which `generate --spec` renders the same image, and prints both paths. Without `--name`, both take the image's own name. It refuses to replace an existing copy or spec unless `--force` is given. Each adoption is listed in the run directory's `kept.json`, with the paths of the copy and the spec and the time it was kept. `thor-image keep --help` states its options.

## Prune

To free the disk that rejected renders take, delete the images that were not kept from old runs:

```bash
thor-image prune --dry-run
thor-image prune
```

`prune` scans the runs under the same output directory as `generate`, and in each run older than seven days deletes the images that `run.json` lists and `kept.json` does not. It keeps `run.json`, `kept.json`, and `review.html` as a log of what was tried, and never deletes a file that `run.json` does not list. A run's age comes from the time recorded in its `run.json`. `--older-than` sets another age, such as `1d` or `12h`. `--whole-runs` also deletes each old run directory that has no kept image and contains only files that thor-image wrote. Given run directories, `prune` prunes exactly those runs, whatever their age, and scans nothing:

```bash
thor-image prune --whole-runs ~/.cache/thor-image/app/20261124-123456
```

That form does not take `--older-than` or `--output-dir`. `prune` reports what it deleted per run and in total, and with `--dry-run` deletes nothing. A run whose records are invalid is skipped and reported, as is a named directory without a readable `run.json`, and `prune` exits 1. `thor-image prune --help` states its options.

## App images

The package ships a `create-app-image` agent skill, which creates an image that represents an app in a requested style and embeds it in the app's README. It composes the prompt from the app's own docs, renders candidates, asks which to keep, and keeps, embeds, and prunes through the commands above. A repository adopts it by declaring the package in its `.agents/codeassembly.yaml`, then running `codeassembly sync`:

```yaml
packages:
  use: ['@williamthorsen/image-tools']
```

Then ask the agent to create an image to represent the app in a style, such as `oil`. The skill embeds the image per its [README embedding standard](./agents/skills/create-app-image/SKILL.md#readme-embedding-standard), which states the image's location, size, caption, and placement.

## Spec files

To keep an adopted image reproducible, keep its recipe in a YAML file beside it, which `keep` writes, and render from that file:

```yaml
# lighthouse.render.yaml
image_tools_version: '0.3.0'
subject: a lighthouse in a storm
styles: [oil]
model: qwen-image-2512
seeds: [1042]
size: 1024x768
```

```bash
thor-image generate --spec lighthouse.render.yaml
```

A flag given with `--spec` overrides the file's value for that run, so trying another seed does not need an edit; a flag that takes several values, such as `--seed`, replaces the file's list:

```bash
thor-image generate --spec lighthouse.render.yaml --seed 7 --dry-run
```

To pin the exact prompt rather than a style's template, give `prompt`, copied from `run.json`, in place of `subject` and `styles`, with an optional `negative_prompt`. Each image is then named `prompt-<seed>.png`. Relative `references` and `output_dir` resolve against the spec's directory. `generate` refuses a spec whose `image_tools_version` differs from the version that `thor-image --version` prints, and its error names the `pnpm dlx` command that runs the pinned version. An invalid spec is refused with one line per problem, which names the field.

## Models

`--model` selects one of three models:

- `qwen-image-2.1-turbo` (default): the only one that takes reference images. Its weights are published under the Qwen Research License, which does not permit commercial use.
- `z-image-turbo`: published under Apache 2.0.
- `qwen-image-2512`: published under Apache 2.0, and the slowest, at 40 steps per image.

Only `qwen-image-2512` applies a style's `negative_prompt`. The two turbo models run without classifier-free guidance, so for them a style excludes things by what its `prompt` says. `run.json` records each image's steps and guidance, and records a negative prompt only for a model that applies it.

## Sprites

`thor-image sprites` renders pixel art written as text to one PNG strip per sprite, and prints a CSS rule per sprite on stdout:

```bash
thor-image sprites sprites.json --png-dir ./sprites > sprites.css
```

`--png-dir` also writes each strip to `<dir>/<sprite>.png`; without it, the CSS alone carries the strips as data URIs. The data file declares a palette and the sprites:

```json
{
  "palette": { ".": null, "k": "#1d1b26", "b": "#1868db" },
  "sprites": {
    "hero-walk": { "frames": [[".kk.", "kbbk"], [".bb.", "kkkk"]] }
  }
}
```

- `palette` maps one printable ASCII character to `#rrggbb`, or to `null` for a transparent pixel, with at most 16 colours; `null` entries do not count toward the limit.
- `sprites` maps a name matching `[a-z0-9-]+` to its `frames`. Each frame lists its rows, top to bottom, of palette characters. Every row of a sprite has the same length, and every frame the same number of rows. A still image is a sprite with one frame.

Each rule sizes the element to one frame and the background to the strip, at one CSS pixel per pixel of art:

```css
.sprite-hero-walk {
  width: 4px;
  height: 2px;
  background: url(data:image/png;base64,…) 0 0 / 8px 2px no-repeat;
  --frames: 2;
  --last-x: -4px;
}
```

`--last-x` is the offset of the last frame. To play a sprite of two or more frames once and rest on its last frame, rest the element at `var(--last-x) 0` and animate from `0 0`; `jump-none` makes the first and last steps show the first and last frames:

```css
.sprite-hero-walk {
  background-position: var(--last-x) 0;
  animation: play 0.4s steps(var(--frames), jump-none);
  image-rendering: pixelated;
}

@keyframes play {
  from {
    background-position: 0 0;
  }
}
```

`steps()` needs at least two steps with `jump-none`, so a one-frame sprite is shown without the animation. To enlarge a sprite, scale it with `transform: scale()` or `zoom`; `image-rendering: pixelated` keeps its edges sharp.
