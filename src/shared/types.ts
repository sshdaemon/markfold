/** A markdown file as the folder listing describes it. */
export interface FoundFile {
  /** Path below the searched folder, for example `tickets/login.plan.md`. */
  path: string;
  url: string;
  size: number;
  modified: number;
}

/** A markdown file with the parts of its content the search reads. */
export interface IndexedDoc extends FoundFile {
  title: string;
  /** Every heading, one per line. */
  headings: string;
  text: string;
}

export interface DocIndex {
  root: string;
  files: IndexedDoc[];
}
