/** A labelled example in the layout of the triage's state, one line of the file that `thor-decide calibrate` reads. */
export interface CalibrationExample {
  readonly id: string;
  readonly state: string;
  /** Whether the judge returned at least one action for the group. */
  readonly label: boolean;
}

/** The settings of a run that records a calibration example for each group that the judge judges. */
export interface ExamplesOptions {
  /** The bound on the items' text with which the triage builds its state, the config's `triage.max-chars`. */
  readonly maxChars: number;
  /** Receives each example as soon as the judge returns; an error that it throws ends the run. */
  readonly record: (example: CalibrationExample) => Promise<void>;
}
