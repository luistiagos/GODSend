/** One disc of a multi-disc release as /browse/releases sends it. */
export interface ReleaseDiscEntry {
  name: string;
  disc_number: number;
  subtitle?: string;
  /** Other dumps of this same disc that the backend's choice left out. */
  alternates?: string[];
}

export interface ReleaseLike {
  release_title: string;
  discs: ReleaseDiscEntry[];
}

/** What the backend knows about one catalog name that belongs to a multi-disc release. */
export interface DiscMembership<R extends ReleaseLike = ReleaseLike> {
  releaseTitle: string;
  discNumber: number;
  subtitle?: string;
  release: R;
  /** Set on a dump the backend did not choose: the chosen dump of the same disc. */
  alternateOf?: string;
}

/**
 * Maps every catalog name of every multi-disc release to its release. The chosen dump of each
 * disc maps as before; each alternate dump maps to the same release with `alternateOf`, so the
 * view keeps it inside the release instead of offering it as a loose one-disc version
 * [[multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21]].
 */
export function buildDiscMembership<R extends ReleaseLike>(releases: R[]): Map<string, DiscMembership<R>> {
  const membership = new Map<string, DiscMembership<R>>();
  for (const release of releases) {
    for (const disc of release.discs || []) {
      membership.set(disc.name, {
        releaseTitle: release.release_title,
        discNumber: disc.disc_number,
        subtitle: disc.subtitle,
        release,
      });
    }
  }
  for (const release of releases) {
    for (const disc of release.discs || []) {
      for (const alt of disc.alternates || []) {
        if (membership.has(alt)) continue;
        membership.set(alt, {
          releaseTitle: release.release_title,
          discNumber: disc.disc_number,
          subtitle: disc.subtitle,
          release,
          alternateOf: disc.name,
        });
      }
    }
  }
  return membership;
}

/**
 * An alternate dump is redundant when the dump the backend chose for its disc is on screen too:
 * listing both would count the disc twice and queue it twice. When the chosen dump is not shown,
 * the alternate is the only representative of that disc and stays.
 */
export function isRedundantAlternate(
  membership: { alternateOf?: string } | undefined,
  shownNames: ReadonlySet<string>,
): boolean {
  return membership?.alternateOf !== undefined && shownNames.has(membership.alternateOf);
}
