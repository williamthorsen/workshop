/** A model that `generate` can render with, as mflux names and loads it. */
export interface ImageModel {
  /** The id that `--model` takes. */
  readonly id: string;
  /** The licence under which the model's weights are published. */
  readonly licence: { readonly name: string; readonly url: string };
  /** The Hugging Face repository that mflux loads, which mflux calls the model's `model_name`. */
  readonly modelName: string;
  /** The most reference images that the model's edit variant takes, or 0 when the model lacks one. */
  readonly maxReferences: number;
  /** The mflux pipeline class of each variant, as `module:Class`; `edit` is absent when the model lacks one. */
  readonly pipelines: { readonly edit?: string; readonly txt2img: string };
  /** The denoising steps that `generate` renders with. */
  readonly steps: number;
  /** The guidance scale that `generate` renders with. */
  readonly guidance: number;
  /** Whether the model's guidance lets a negative prompt change its output. */
  readonly appliesNegativePrompt: boolean;
}

/** The model that `generate` renders with when `--model` is absent. */
export const DEFAULT_MODEL_ID = 'qwen-image-2.1-turbo';

/** The models that `generate` can render with, by `--model` id. */
export const MODELS: readonly ImageModel[] = [
  {
    id: 'qwen-image-2.1-turbo',
    licence: { name: 'Qwen Research License', url: 'https://huggingface.co/Qwen/Qwen-Image-2.1-Turbo' },
    modelName: 'Qwen/Qwen-Image-2.1-Turbo',
    maxReferences: 10,
    pipelines: {
      edit: 'mflux.models.qwen21.variants.edit.qwen_image_21_edit:QwenImage21Edit',
      txt2img: 'mflux.models.qwen21.variants.txt2img.qwen_image_21:QwenImage21',
    },
    steps: 8,
    // mflux rejects any other guidance for this distilled model.
    guidance: 1,
    appliesNegativePrompt: false,
  },
  {
    id: 'z-image-turbo',
    licence: { name: 'Apache-2.0', url: 'https://huggingface.co/Tongyi-MAI/Z-Image-Turbo' },
    modelName: 'Tongyi-MAI/Z-Image-Turbo',
    maxReferences: 0,
    pipelines: { txt2img: 'mflux.models.z_image.variants.z_image:ZImage' },
    steps: 9,
    // mflux renders this distilled model at guidance 0 whatever it is given.
    guidance: 0,
    appliesNegativePrompt: false,
  },
  {
    id: 'qwen-image-2512',
    licence: { name: 'Apache-2.0', url: 'https://huggingface.co/Qwen/Qwen-Image-2512' },
    modelName: 'Qwen/Qwen-Image-2512',
    maxReferences: 0,
    pipelines: { txt2img: 'mflux.models.qwen.variants.txt2img.qwen_image:QwenImage' },
    steps: 40,
    guidance: 4,
    appliesNegativePrompt: true,
  },
];

/** The `--model` ids, in the order in which help lists them. */
export const MODEL_IDS = MODELS.map(({ id }) => id);
