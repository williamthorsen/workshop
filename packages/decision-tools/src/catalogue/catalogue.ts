/** A model that the runner can download and serve, with every pin that makes a start reproducible. */
export interface CatalogueEntry {
  readonly id: string;
  readonly description: string;
  /** The Hugging Face repository and revision of the weights. */
  readonly model: { readonly repo: string; readonly revision: string };
  /** The vendor's server code: the repository, the revision, and each file with its SHA-256 digest. */
  readonly helper: {
    readonly repo: string;
    readonly revision: string;
    readonly shim: HelperFile;
    readonly shimMlx: HelperFile;
  };
  readonly pythonVersion: string;
  /** The packages, as `uv --with` requirements, that the server runs with. */
  readonly packages: readonly string[];
  /**
   * The server's environment, in which `{model}` stands for the model's directory. The vendor fitted the readout
   * constants on this build, so they are part of the pin.
   */
  readonly env: Readonly<Record<string, string>>;
}

/** A file of the vendor's server code, by its path in the repository and its SHA-256 digest. */
export interface HelperFile {
  readonly path: string;
  readonly sha256: string;
}

/** The `huggingface-hub` release whose `hf` command downloads an entry. */
export const HUGGINGFACE_HUB_REQUIREMENT = 'huggingface-hub==1.32.0';

/** The catalogue entries by id; the design doc's "Models" section states why each is there. */
export const CATALOGUE: Readonly<Record<string, CatalogueEntry>> = {
  'openjev-mlx-4bit': {
    id: 'openjev-mlx-4bit',
    description: 'OpenJev, 27B, MLX 4-bit',
    model: { repo: 'openjev/openjev-MLX-4bit', revision: '63aecab0abcba710f38270ddc1061fb2e3d8d143' },
    helper: {
      repo: 'openjev/openjev',
      revision: '1c341f65bfe5d50fdb935c71e9739c9e0938d6c4',
      shim: { path: 'helper/shim.py', sha256: '81a22f1b1b8912a465059207ef9f60b7c6c16b4de6372305d867efbe38a1987a' },
      shimMlx: {
        path: 'helper/shim_mlx.py',
        sha256: 'fa80dd5b1ae4b3077380669ef9bd22e74e552ac314e50b343c6bfd88658718d4',
      },
    },
    pythonVersion: '3.12',
    packages: ['mlx==0.32.2', 'mlx-lm==0.31.3', 'transformers==5.17.0', 'openai==3.16.2', HUGGINGFACE_HUB_REQUIREMENT],
    env: {
      TOKENIZER: '{model}',
      SHIM_MODEL: '{model}',
      READOUT_T: '0.85',
      READOUT_NOUL_T: '1.829074',
      READOUT_NOUL_BIAS: '0',
      READOUT_TARGETED: '1',
      READOUT_INSTR_STYLE: 'pyrepr',
      SHIM_STAGGER: '1',
    },
  },
};

/** The entry that the runner serves when the config does not name one. */
export const DEFAULT_MODEL = 'openjev-mlx-4bit';
