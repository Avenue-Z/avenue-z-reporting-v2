// The peak sweep (labels-apart.kit.tsx, peakSweep) for a peak of 9,000, part 1 of 2 of the ranges from 1 to 93 days.
// One file per peak size and part, so no file runs long enough for vitest's call to its worker to time out.
import { peakSweep } from './labels-apart.kit'

peakSweep(9_000, 0)
