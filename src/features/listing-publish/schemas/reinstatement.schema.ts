import { z } from "zod";

import { stopNote } from "./stop-reason.schema";

// The reinstatement's note (listing-publish US-8 AC-4, E06S8-D3): required, with the stop note's rule.

export const reinstatementSchema = z.object({ note: stopNote });

export type ReinstatementInput = z.output<typeof reinstatementSchema>;
