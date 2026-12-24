import { DevToolsError, type DevToolsPage } from '../portable/openDevToolsPage.ts';
import { buildRevokeScripts, type RevokeScriptOptions } from '../revoke/buildRevokeScripts.ts';

/**
 * Builds an in-memory page that answers the scripts of `buildRevokeScripts` for the options that it is given, and
 * records each script that it ran by name. Any other expression throws, so that a test notices a script that it does
 * not answer.
 */
export function createFakeRevokePage(options: FakeRevokePageOptions): FakeRevokePage {
  const {
    closes = true,
    confirmClickable = true,
    confirmTargets = 1,
    dialog = 'named',
    failOn,
    reload = 'load',
    revokeClickable = true,
    revokeTargets = 1,
    revokeTargetsAfterReload = 0,
    timeoutMilliseconds,
  } = options;
  const scripts = buildRevokeScripts(options);
  const calls: FakeRevokePageCall[] = [];
  let reloaded = false;

  /** Records the call, throwing a page failure when the test asks for one at this call. */
  function record(call: FakeRevokePageCall): void {
    calls.push(call);
    if (failOn === call) throw new DevToolsError('timeout', `The browser did not answer ${call}.`);
  }

  /** Returns what the script answers, or throws for a script that the fake does not know. */
  function answer(expression: string): unknown {
    switch (expression) {
      case scripts.countRevokeTargets:
        record('count-revoke');
        return reloaded ? revokeTargetsAfterReload : revokeTargets;
      case scripts.clickRevoke:
        record('click-revoke');
        return revokeClickable;
      case scripts.waitForDialog(timeoutMilliseconds):
        record('wait-dialog');
        return { appeared: dialog !== 'none', named: dialog === 'named' };
      case scripts.countConfirmTargets:
        record('count-confirm');
        return confirmTargets;
      case scripts.clickConfirm:
        record('click-confirm');
        return confirmClickable;
      case scripts.waitForClose(timeoutMilliseconds):
        record('wait-close');
        return { done: closes };
    }

    throw new Error(`The fake page does not answer: ${expression}`);
  }

  const page: DevToolsPage = {
    close: () => {
      calls.push('close');
    },
    evaluate: (expression) => {
      try {
        return Promise.resolve(answer(expression));
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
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
export interface FakeRevokePage {
  readonly calls: FakeRevokePageCall[];
  readonly page: DevToolsPage;
}

/** A script or command that reached the fake, named by what it does. */
export type FakeRevokePageCall =
  | 'click-confirm'
  | 'click-revoke'
  | 'close'
  | 'count-confirm'
  | 'count-revoke'
  | 'reload'
  | 'wait-close'
  | 'wait-dialog';

/** What the fake page shows and how it fails; every omitted option is the uneventful case. */
export interface FakeRevokePageOptions extends RevokeScriptOptions {
  /** Whether the dialog closes after the confirmation. */
  readonly closes?: boolean;
  readonly confirmClickable?: boolean;
  /** How many elements inside the dialog the confirm selector matches. */
  readonly confirmTargets?: number;
  /** Whether a dialog appears after the click, and whether it names the label. */
  readonly dialog?: 'named' | 'none' | 'unnamed';
  /** Makes this script fail as an unanswered request. */
  readonly failOn?: FakeRevokePageCall;
  readonly reload?: 'fail' | 'load';
  readonly revokeClickable?: boolean;
  /** How many elements the revoke selector matches before the reload. */
  readonly revokeTargets?: number;
  /** How many elements the revoke selector matches after the reload. */
  readonly revokeTargetsAfterReload?: number;
  /** The wait that the revocation asks for, which the fake needs to recognize the wait scripts. */
  readonly timeoutMilliseconds: number;
}
