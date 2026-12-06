// The Strand mark as the favicon draws it: ink strands on the ember tile.
// Paths copied from public/favicon.svg, which scripts/icons.ts generates
// from src/web/lib/strand.ts.

import { C } from "./theme";

export const STRAND_PATHS = [
  "M69 13.05 L69 10 A9 9 0 0 0 51 10 L51 23.442 Z M51 52.309 L51 90 A9 9 0 0 0 69 90 L69 41.917 Z",
  "M72.5 84.93 L75.141 86.454 A9 9 0 0 0 84.141 70.866 L72.5 64.145 Z M47.5 49.711 L14.859 30.866 A9 9 0 0 0 5.859 46.454 L47.5 70.496 Z",
  "M8.5 52.021 L5.859 53.546 A9 9 0 0 0 14.859 69.134 L26.5 62.413 Z M51.5 47.979 L84.141 29.134 A9 9 0 0 0 75.141 13.546 L33.5 37.587 Z",
];

/** The tile, with each strand's reveal (0 to 1) so the weave can build in. */
export function StrandTile({ size, strands = [1, 1, 1] }: { size: number; strands?: number[] }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100">
      <rect width="100" height="100" rx="22" fill={C.ember} />
      <g transform="translate(14 14) scale(0.72)">
        {STRAND_PATHS.map((d, i) => {
          const t = strands[i] ?? 1;
          return (
            <path
              key={d}
              d={d}
              fill={C.ink}
              opacity={t}
              transform={`translate(50 50) scale(${0.6 + 0.4 * t}) rotate(${(1 - t) * -40}) translate(-50 -50)`}
            />
          );
        })}
      </g>
    </svg>
  );
}
