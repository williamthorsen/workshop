import { buildPageScripts, type PageScriptOptions } from '../capture/buildPageScripts.ts';
import { DevToolsError, type DevToolsPage } from '../portable/openDevToolsPage.ts';

/**
 * Builds an in-memory page that answers the scripts of `buildPageScripts` for the selectors that it is given, and
 * records each script that it ran by name. Any other expression throws, so that a test notices a script it does not
 * answer.
 */
export function createFakePage(options: FakePageOptions): FakePage {
  const {
    clickTargets = 1,
    clickable = true,
    failOn,
    reload = 'load',
    shownValue,
    timeoutMilliseconds,
    valueAfterReload = '',
    valueBeforeClick = '',
  } = options;
  const scripts = buildPageScripts(options);
  const calls: FakePageCall[] = [];
  let clicked = false;
  let reloaded = false;

  /** Records the call, throwing a page failure when the test asks for one at this call. */
  function record(call: FakePageCall): void {
    calls.push(call);
    if (failOn === call) throw new DevToolsError('timeout', `The browser did not answer ${call}.`);
  }

  const page: DevToolsPage = {
    close: () => {
      calls.push('close');
    },
    evaluate: (expression) => {
      try {
        if (expression === scripts.countClickTargets) {
          record('count');
          return Promise.resolve(clickTargets);
        }
        if (expression === scripts.click) {
          record('click');
          clicked = clickable;
          return Promise.resolve(clickable);
        }
        if (expression === scripts.waitForValue(timeoutMilliseconds)) {
          record('wait');
          return Promise.resolve(shownValue === undefined ? { found: false } : { found: true, value: shownValue });
        }
        if (expression === scripts.isValueGone) {
          record('gone');
          const shown = reloaded ? valueAfterReload : clicked ? (shownValue ?? '') : valueBeforeClick;
          return Promise.resolve(shown === '');
        }
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }

      return Promise.reject(new Error(`The fake page does not answer: ${expression}`));
    },
    reload: () => {
      calls.push('reload');
      if (reload === 'fail') return Promise.reject(new DevToolsError('timeout', 'The page did not load.'));

      reloaded = true;
      return Promise.resolve();
    },
    url: 'https://id.example.com/tokens',
  };

  return { calls, page };
}

/** A fake page, with the calls that reached it. */
export interface FakePage {
  readonly calls: FakePageCall[];
  readonly page: DevToolsPage;
}

/** A script or command that reached the fake, named by what it does. */
export type FakePageCall = 'click' | 'close' | 'count' | 'gone' | 'reload' | 'wait';

/** What the fake page shows and how it fails. */
export interface FakePageOptions extends PageScriptOptions {
  /** How many elements the click selector matches. */
  readonly clickTargets?: number;
  readonly clickable?: boolean;
  /** Makes this script fail as an unanswered request. */
  readonly failOn?: FakePageCall;
  readonly reload?: 'fail' | 'load';
  /** The value that appears after the click; by default, none appears. */
  readonly shownValue?: string;
  /** The wait that the capture asks for, which the fake needs to recognize the wait script. */
  readonly timeoutMilliseconds: number;
  /** What the value element shows after the reload; by default, nothing. */
  readonly valueAfterReload?: string;
  /** What an element that the value selector matches shows before the click; by default, nothing. */
  readonly valueBeforeClick?: string;
}
