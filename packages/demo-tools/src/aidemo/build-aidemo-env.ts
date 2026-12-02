/** The variable that names the Chrome user-data directory on which aidemo records. */
export const CHROME_PROFILE_VARIABLE = 'AIDEMO_CHROME_PROFILE';

/** Variables that make aidemo send narration to OpenAI for captions, even when the voice is local. */
export const OPENAI_VARIABLES: readonly string[] = ['AIDEMO_OPENAI_BASE_URL', 'OPENAI_API_KEY', 'OPENAI_BASE_URL'];

/**
 * Returns `baseEnv` without the OpenAI variables, overlaid with `declaredEnv`, so that only an OpenAI variable that
 * the configuration declares reaches aidemo. The recording profile is the first non-empty one of `declaredEnv`,
 * `baseEnv`, and `defaultProfileDir`, because aidemo treats an empty value as unset and falls back to a profile inside
 * its install.
 */
export function buildAidemoEnv(
  baseEnv: NodeJS.ProcessEnv,
  declaredEnv: Readonly<Record<string, string>>,
  defaultProfileDir: string,
): NodeJS.ProcessEnv {
  const inherited = Object.entries(baseEnv).filter(([name]) => !OPENAI_VARIABLES.includes(name));
  const profile = findProfileOverride(baseEnv, declaredEnv) ?? defaultProfileDir;

  return { ...Object.fromEntries(inherited), ...declaredEnv, [CHROME_PROFILE_VARIABLE]: profile };
}

/**
 * Returns the recording profile that the configuration or the environment names, the declared one first, or
 * `undefined` when neither names a non-empty one.
 */
export function findProfileOverride(
  baseEnv: NodeJS.ProcessEnv,
  declaredEnv: Readonly<Record<string, string>>,
): string | undefined {
  return omitEmpty(declaredEnv[CHROME_PROFILE_VARIABLE]) ?? omitEmpty(baseEnv[CHROME_PROFILE_VARIABLE]);
}

// region | Helpers

/** Returns `value` unless it is empty. */
function omitEmpty(value: string | undefined): string | undefined {
  return value === '' ? undefined : value;
}

// endregion | Helpers
