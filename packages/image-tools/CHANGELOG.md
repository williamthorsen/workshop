# Changelog

All notable changes to this project will be documented in this file.

## 0.3.1 — 2026-12-31

### 📦 Dependencies

- Upgrade eslint-config-typescript and json-schema-to-typescript to their latest majors (#1226)

  Upgrades `@williamthorsen/eslint-config-typescript` to 25.0.0 and `json-schema-to-typescript` to 18.3.0, and adapts the source to each new version. Applies the autofix of the newly enabled `no-unnecessary-type-annotations` rule, which removes redundant type annotations across the packages, and removes a compile option that `json-schema-to-typescript` 18 dropped while leaving memex's generated types unchanged.

## 0.3.0 — 2026-12-22

### 🎉 Features

- Adds `--model qwen-image-2512`, an Apache 2.0 model that renders at 40 steps and guidance 4 and, unlike the two turbo models, applies a style's `negative_prompt`. (#1102)
- Lists every model in `thor-image generate --help` with its licence, whether it applies a style's `negative_prompt`, and which model is the default. (#1102)
- Records each image's guidance and steps in `run.json`, in a dry run as well, states both in the dry-run summary, and records a negative prompt only for a model that applies it. (#1102)
- Adds the `--spec <file>` option to `thor-image generate`, which reads the run's subject, styles, model, size, seeds, references, and output directory from a YAML render spec, lets each flag given with it override the spec's value, and refuses a spec whose `image_tools_version` differs from the running version. (#1103)
- Adds the spec field `prompt`, with an optional `negative_prompt`, which renders a prompt copied from `run.json` verbatim and without a style, naming each image `prompt-<seed>.png`. (#1103)
- Adds the fields `imageToolsVersion` and `spec` to `run.json`, which record the image-tools version that ran and the absolute path of the spec that the run read, or `null`, and sets `style` and `subject` to `null` for an image rendered from a literal prompt. (#1103)
- Changes the default output directory of `thor-image generate` from `./thor-image` in the working directory to `$XDG_CACHE_HOME/thor-image/<project>`, or `~/.cache/thor-image/<project>` when `XDG_CACHE_HOME` is not an absolute path, where `<project>` is the name of the repository's main checkout, which all of its worktrees share, or of the working directory outside a repository. (#1104)
- Adds `thor-image review <run-dir>`, which writes `review.html` into the run directory and prints its path: a page that groups the run's images by style with each style's prompt, labels each image with its style and seed, and marks each image whose file is missing, which `--json` also lists. (#1105)
- Adds `thor-image keep`, which copies a run's image into the `--to` directory under its own name or `--name`, writes beside it the spec from which `generate --spec` renders that image again, lists the adoption in the run's `kept.json`, and refuses to replace an existing copy or spec unless `--force` is given. (#1106)
- Adds the `thor-image prune` command, which deletes the images that were not kept from each run older than `--older-than` (default `7d`), and with `--whole-runs` deletes each old run that does not contain any kept image and whose files were all written by `thor-image`. (#1107)
- Adds the `create-app-image` agent skill to `@williamthorsen/image-tools`, which a repository installs through `codeassembly sync` and which composes a prompt from an app's docs, renders candidates with `thor-image`, asks the developer to choose one, and embeds the chosen image in the app's README per the embedding standard that the skill defines. (#1109)
- Adds run-directory operands to `thor-image prune`, which then prunes exactly the named runs whatever their age, without scanning the output directory, and rejects `--older-than` and `--output-dir`. (#1109)

## 0.2.1 — 2026-11-27

### 🐛 Bug fixes

- Fixes the issue that `thor-image sprites` rejected a palette of 16 colours plus a transparent (`null`) entry, because it counted transparent entries toward the limit of 16 colours. (#1014)

## 0.2.0 — 2026-11-27

### 🎉 Features

- Adds the `thor-image sprites` command, which reads a JSON file of a palette and sprites, renders each sprite's frames left to right as one PNG strip, and prints a CSS rule per sprite that embeds the strip and sets `--frames` and `--last-x` for a `steps()` animation that rests on the last frame. (#1012)

## 0.1.0 — 2026-11-24

### 🎉 Features

- Adds `thor-image generate`, which places a subject into the prompt template of each `--style` named from `catalogue/styles.yaml` (or `--style all`) and renders it with `qwen-image-2.1-turbo` (the default, which also restyles `--reference` images and does not permit commercial use) or the Apache-2.0 `z-image-turbo`, through mflux run by `uv` on Apple Silicon. (#1008)
- Adds a `run.json` record that `generate` writes beside each run's images, stating per image the model, its licence, the mflux version, the full prompt, the seed, and the settings needed to reproduce it, and that `--json` prints on stdout, including the partial record of a run that failed partway. (#1008)

### 🏗️ Internal features

- Adds the `@williamthorsen/image-tools` package, whose `thor-image` binary prints only its help and version, and registers `image-tools` in the `scope:*` labels, the ESLint root-module allowlist, the README package table, and `AGENTS.md`. (#1007)

<!-- Generated by release-kit. Do not edit this file. Use .meta/changelog-overrides.json to override entries. -->
