// The peak sweep (labels-apart.kit.tsx, peakSweep) for a peak of 1,234,567, part 2 of 2 of the ranges from 1 to 93 days.
// One file per peak size and part, so no file runs long enough for vitest's call to its worker to time out.
import { peakSweep } from './labels-apart.kit'

peakSweep(1_234_567, 1)
