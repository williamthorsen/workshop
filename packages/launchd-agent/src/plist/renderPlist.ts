import { type AgentDomain, findSessionType } from '../agent/agent-targets.ts';
import { type AgentCalendarTime, CALENDAR_FIELDS, listCalendarTimes } from './calendar-times.ts';

/** What launchd needs to know to run an agent. */
export interface AgentSpec {
  /**
   * The launchd domain that loads the agent, `gui` by default. The plist confines the agent to the domain's session
   * type, so that launchd never loads it into the other domain.
   */
  domain?: AgentDomain;
  /** Variables set in the agent's environment. A `PATH` entry replaces the default `PATH` entirely. */
  environment?: Readonly<Record<string, string>>;
  /** The launchd label, which also names the plist file and addresses the agent in launchctl. */
  label: string;
  /** Directory holding the agent's stdout and stderr logs. */
  logDir: string;
  /** The command that launchd runs. Its first element, the program, must be an absolute path: launchd has no shell. */
  programArguments: readonly string[];
  trigger: AgentTrigger;
}

/**
 * When launchd starts the agent beyond its start at load: never again, every `startIntervalSec` seconds, skipping
 * rather than queueing an interval missed during sleep, at each `startCalendarInterval` time, running a time missed
 * during sleep at the next wake, or again whenever its process exits. Only a calendar trigger can skip the start at
 * load.
 */
export type AgentTrigger =
  | { runAtLoad: true }
  | { startIntervalSec: number }
  | {
      /** Skips the start at load, at each login and install, so that the agent runs only at its calendar times. */
      runAtLoad?: false;
      startCalendarInterval: AgentCalendarTime | readonly AgentCalendarTime[];
    }
  | { keepAlive: true };

/** What `renderPlist` takes from the machine rather than from the spec. */
export interface RenderPlistOptions {
  /** The Homebrew bin directory to put ahead of the system's on `PATH`, or `undefined` to leave it out. */
  homebrewBin?: string | undefined;
}

/** The `PATH` that launchd gives an agent whose plist sets none. */
const LAUNCHD_DEFAULT_PATH = '/usr/bin:/bin:/usr/sbin:/sbin';

const PLIST_DOCTYPE =
  // eslint-disable-next-line unicorn/prefer-https -- the DOCTYPE is a fixed identifier that launchd never fetches.
  '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">';

/**
 * Renders the agent's launchd property list. Its `PATH` is the Homebrew bin, when one is given, followed by launchd's
 * default, because launchd supplies a minimal environment that does not name Homebrew.
 */
export function renderPlist(spec: AgentSpec, options: RenderPlistOptions = {}): string {
  const { domain = 'gui', label, logDir, programArguments, trigger } = spec;
  const argumentLines = programArguments.map((argument) => `    <string>${escapeXml(argument)}</string>`);

  return `<?xml version="1.0" encoding="UTF-8"?>
${PLIST_DOCTYPE}
<plist version="1.0">
<dict>
  <key>EnvironmentVariables</key>
  <dict>
${renderEnvironment(spec, options)}  </dict>
${renderKeepAlive(trigger)}  <key>Label</key>
  <string>${escapeXml(label)}</string>
  <key>LimitLoadToSessionType</key>
  <string>${findSessionType(domain)}</string>
  <key>ProgramArguments</key>
  <array>
${argumentLines.join('\n')}
  </array>
${renderRunAtLoad(trigger)}  <key>StandardErrorPath</key>
  <string>${escapeXml(logDir)}/stderr.log</string>
  <key>StandardOutPath</key>
  <string>${escapeXml(logDir)}/stdout.log</string>
${renderCalendarInterval(trigger)}${renderInterval(trigger)}</dict>
</plist>
`;
}

// region | Helpers

/** Builds the default `PATH`: the Homebrew bin, when known, ahead of launchd's default. */
function buildDefaultPath(homebrewBin: string | undefined): string {
  return homebrewBin === undefined ? LAUNCHD_DEFAULT_PATH : `${homebrewBin}:${LAUNCHD_DEFAULT_PATH}`;
}

/** Escapes the three characters that would otherwise close a plist element or open an entity. */
function escapeXml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/**
 * Renders the `StartCalendarInterval` entry, which sorts after the log paths, for a calendar trigger: a dictionary for
 * one time, and an array of dictionaries for several.
 */
function renderCalendarInterval(trigger: AgentTrigger): string {
  if (!('startCalendarInterval' in trigger)) return '';

  const times = listCalendarTimes(trigger.startCalendarInterval);
  const [first] = times;
  const value =
    times.length === 1 && first !== undefined
      ? renderCalendarTime(first, '  ')
      : `  <array>\n${times.map((time) => renderCalendarTime(time, ' '.repeat(4))).join('')}  </array>\n`;

  return `  <key>StartCalendarInterval</key>\n${value}`;
}

/** Renders one calendar time as a dictionary of the fields that it sets, at the given indent. */
function renderCalendarTime(time: AgentCalendarTime, indent: string): string {
  const entries = CALENDAR_FIELDS.map(({ field, key }) => {
    const value = time[field];
    return value === undefined ? '' : `${indent}  <key>${key}</key>\n${indent}  <integer>${value}</integer>\n`;
  });

  return `${indent}<dict>\n${entries.join('')}${indent}</dict>\n`;
}

/** Renders the `EnvironmentVariables` entries in key order, the default `PATH` among them unless the spec sets one. */
function renderEnvironment({ environment }: AgentSpec, { homebrewBin }: RenderPlistOptions): string {
  const variables = { PATH: buildDefaultPath(homebrewBin), ...environment };

  return Object.entries(variables)
    .toSorted(([left], [right]) => (left < right ? -1 : 1))
    .map(([key, value]) => `    <key>${escapeXml(key)}</key>\n    <string>${escapeXml(value)}</string>\n`)
    .join('');
}

/** Renders the `StartInterval` entry, which sorts after the log paths, for an interval trigger. */
function renderInterval(trigger: AgentTrigger): string {
  return 'startIntervalSec' in trigger
    ? `  <key>StartInterval</key>\n  <integer>${trigger.startIntervalSec}</integer>\n`
    : '';
}

/** Renders the `KeepAlive` entry, which sorts before the label, for a keep-alive trigger. */
function renderKeepAlive(trigger: AgentTrigger): string {
  return 'keepAlive' in trigger ? '  <key>KeepAlive</key>\n  <true/>\n' : '';
}

/** Renders the `RunAtLoad` entry, which is false only for a calendar trigger that skips the start at load. */
function renderRunAtLoad(trigger: AgentTrigger): string {
  const runAtLoad = !('startCalendarInterval' in trigger && trigger.runAtLoad === false);
  return `  <key>RunAtLoad</key>\n  <${runAtLoad}/>\n`;
}

// endregion | Helpers
