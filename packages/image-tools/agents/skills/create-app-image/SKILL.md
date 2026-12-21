---
name: create-app-image
description: Create an image that represents an application in a requested style, and embed it in the app's README. Composes the prompt from the app's own docs, renders several seeds with thor-image, presents a contact sheet with a reading of each image, asks the developer for one verdict per round, then keeps the chosen image with its spec and prunes the rest. Use when asked to "create an image to represent application X in style Y".
user-invocable: true
---

# Create app image

Produce one image that represents an app, chosen by the developer from rendered candidates, and embed it in the app's README per the [README embedding standard](#readme-embedding-standard). The developer judges the images; the skill does every other step. Each round runs without interruption up to one question, and the developer answers it in their own words: Turning a verdict into prompt changes is the skill's work, not theirs. Expect several rounds, and an image that needs the developer's eye to choose.

## Arguments

| Argument | Meaning                                                                                  | Default             |
| -------- | ---------------------------------------------------------------------------------------- | ------------------- |
| app      | The app's directory, which contains its `README.md`                                      | The cwd             |
| style    | A style name from the thor-image catalogue, or a free-text description of a visual style | Ask; it is required |
| model    | A model that `thor-image generate --help` lists                                          | `qwen-image-2512`   |

`qwen-image-2512` is the default because it is the one model that applies a negative prompt, which the stereotype negatives below need, and its Apache 2.0 licence permits an image in a public README. Use another model only when the request names it, and then state in the first round's summary that its negatives are not applied.

The app's slug, `<slug>`, is the basename of the app's directory.

## Requirements

`thor-image`, from `@williamthorsen/image-tools`, on the `PATH`, at the version of the package that ships this skill; a Mac with Apple Silicon; and `uv`. The "Installation" section of the `@williamthorsen/image-tools` README states how to install them.

## Process

### Preflight

Run `thor-image --version`. When the command is not found, stop, and report that thor-image is not installed, with the install command from the "Installation" section of the [`@williamthorsen/image-tools` README](https://www.npmjs.com/package/@williamthorsen/image-tools). Keep the printed version for the specs.

Create one scratch directory for the session's specs: `mktemp -d "${TMPDIR:-/tmp}/create-app-image.XXXXXX"`. Stop if it prints nothing.

### Step 1: Compose the prompt

Read the app's `README.md` and any design doc under its `docs/`. Compose the subject only from what the request and those docs state the app does for its user: the person who uses it, what that person does with it, and what changes for them. Leave out how the app is built.

Apply these rules, which come from how the models render a prompt:

- **Describe a person by role and emotion only.** Write "a developer, relieved and confident", not a body, hair, or clothing, unless the request states them. A physical detail that the request did not ask for steers the image away from the request, and a role and an emotion steer it toward the request.
- **Name the person's identity explicitly**, such as "a woman in her thirties". The model draws a man when the prompt names no identity, ignores "androgynous", and barely renders age. When neither the request nor the app's docs name an identity, choose one and state it in the round's summary, so that the developer can change it.
- **Name the stereotype that the subject invites in the negative prompt**, such as "muscular superhero, cape" for empowerment, or "elderly scientist, wild hair, laboratory" for research. The model fills an unstated detail with the stereotype, and a negative that names it suppresses it.
- **Carry the meaning with things, not with relationships between them.** The model renders objects, people, emotions, and style reliably, and renders unreliably which way an object faces, where a mark sits on it, what one object does to another, and where the image ends. Compose a scene that still reads as intended if the model gets every such relationship wrong.

For a catalogue style, fill its template rather than copying it:

```bash
thor-image generate "<subject>" --style <style> --model <model> --dry-run --json
```

Take `images[0].prompt` and `images[0].negativePrompt` from the record, and append the stereotype negatives to the negative prompt. `thor-image generate --help` lists the catalogue's styles. For a free-text style, write the style into the prompt yourself, and write the negative prompt from the stereotype negatives alone.

### Step 2: Render

Write the round's spec to `<scratch>/round-<n>.render.yaml`:

```yaml
image_tools_version: '<the version that thor-image --version printed>'
prompt: <the prompt>
negative_prompt: <the negative prompt>
model: <model>
seeds: [<seed>, ...]
size: 1024x768
```

The first round, and a round after "none", renders four new random seeds, each an integer from 0 to 4294967295. A round that refines a chosen image renders that image's seed alone with the revised prompt: The same seed keeps roughly the same composition. A spec has one prompt for all its seeds, which is why the identity is named in the prompt rather than varied across seeds.

Run `thor-image generate --spec <spec> --json`, and read `runDir` from the record. Rendering takes about a minute per image with `qwen-image-2512`, so give the command a timeout of at least ten minutes. Remember every `runDir` of the session for Step 5. When the command fails, report its stderr and stop.

### Step 3: Review

Run `thor-image review <runDir>`, which prints the path of the run's contact sheet. Try to open the sheet with `open <path>`; when that fails, give the path.

Look at each image in the run directory. They are named `prompt-<seed>.png`, because the spec pins the prompt. Write one line per image, labelled by its seed: what a viewer would take the image to mean, and where that differs from what the image must convey. Judge the meaning, not whether the prompt's elements are present: An element that is present can still convey the wrong thing. Above the lines, state the prompt, the negative prompt, and any identity that you chose.

### Step 4: Ask

Ask exactly one question: which image to keep, by its seed, or what is wrong, in the developer's own words. The readings above are an aid; the developer's verdict decides.

- A seed alone: go to Step 5.
- A seed with what is wrong with it: revise the prompt, render that seed alone (Step 2), and return to Step 3.
- What is wrong, without a seed: revise the prompt, render four new seeds (Step 2), and return to Step 3.

Revise the prompt per the rules of Step 1, so that the next round avoids the cause of what the verdict names rather than the one instance. Add to the negative prompt any stereotype or unrequested detail that appeared. State the revision in one line before rendering.

### Step 5: Keep, embed, and prune

Keep the chosen image with its spec:

```bash
thor-image keep <runDir>/prompt-<seed>.png --to <app>/docs/images --name <slug> --force
```

`keep` writes `<slug>.png` and `<slug>.render.yaml` into `docs/images/`, creating the directory when it is absent, and `--force` replaces both when an earlier image of the app exists.

Embed the image in `<app>/README.md` per the [README embedding standard](#readme-embedding-standard), replacing an earlier embed rather than adding a second.

Delete the session's unkept renders, naming every `runDir` of the session:

```bash
thor-image prune --whole-runs <runDir> ...
```

Report the paths of the image, its spec, and the README. Do not commit: The developer's session commits the image, the spec, and the README change.

## README embedding standard

An app's README shows its image in one way:

- **Files.** The image is `docs/images/<slug>.png`, beside the README, with its spec at `docs/images/<slug>.render.yaml`.
- **Placement.** The block goes after the README's opening paragraph and before its first `##` heading. The opening paragraph stays the first line of the first screen, so the image follows it rather than the H1 directly.
- **Block.** A paragraph containing the image at a display width of 600 pixels and a caption below it:

  ```html
  <p>
    <img src="docs/images/<slug>.png" alt="{what the image literally shows}" width="600" /><br />
    <em>{one sentence on how the image represents the app}</em>
  </p>
  ```

- **Alt text and caption.** The `alt` text describes what the image shows, for a reader who cannot see it. The caption states how the image represents the app. Neither repeats the other.
- **Replacement.** An earlier embed is the block, or a bare `img` element, whose `src` is `docs/images/<slug>.png`. Replace it, wherever it is, with the new block at the standard placement. Leave every other image in the README unchanged.
