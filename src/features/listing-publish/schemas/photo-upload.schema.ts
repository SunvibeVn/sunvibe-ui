import { z } from "zod";

import {
  capturedOnProblem,
  captionProblem,
  fileProblem,
  normalizedCaption,
  type PhotoProblem,
  type SpaceLabel,
  statementProblem,
} from "../lib/photo-form";

/** A field one check of the photo form judges: the issue's message is the problem the check found. */
const checked = <Out, In = Out>(problemOf: (value: In) => PhotoProblem | null) =>
  z.custom<Out>((value) => problemOf(value as In) === null, { error: (issue) => problemOf(issue.input as In) ?? undefined });

/**
 * The photo form's values (listing-publish E06-S11, US-3 AC-2, BR-5, spec section 6), read by the form's action and by
 * its field checks. Each issue's message is a `PhotoProblem`; every field's problem shows at once. The capture date is
 * checked against today in Vietnam at the moment of the check.
 */
export const photoUploadSchema = z.object({
  file: checked<File, File | null>(fileProblem),
  photographerId: checked<string>((id) => (id === "" ? "photographerRequired" : null)),
  capturedOn: checked<string>((day) => capturedOnProblem(day)),
  spaceLabel: checked<SpaceLabel, SpaceLabel | "">((label) => (label === "" ? "spaceRequired" : null)),
  caption: checked<string>(captionProblem).transform(normalizedCaption),
  takenAtUnit: checked<true, boolean>(statementProblem),
  unitUnoccupied: checked<true, boolean>(statementProblem),
  takenWhilePermitted: checked<true, boolean>(statementProblem),
});

export type PhotoUploadInput = z.output<typeof photoUploadSchema>;
