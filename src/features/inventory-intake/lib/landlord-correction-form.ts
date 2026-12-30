import type { IntakeBlock, IntakeLandlord, LandlordCorrectionInput, PaperDocumentType, PaperOwnerState } from "../types";

import { paperState } from "./intake-steps";
import { cleanText } from "./intake-text";
import { type EvidenceProblems, paperProblems, type PaperValues } from "./landlord-evidence-form";

// Accepted evidence as a manager corrects it (property-create paper owner 4.4, BR-29). The landlord stays who they are, so
// there is no phone in it (PL-14); the new evidence waits for somebody else's check.

/** What was typed. A field nobody touched is absent and follows the record. */
export type CorrectionValues = Partial<PaperValues>;
export type CorrectionProblems = Omit<EvidenceProblems, "phone">;

/** What the accepted evidence says, with the name of the record. */
export function shownPaper({ fullName, documentType, documentDate, fileReference }: IntakeLandlord): PaperValues {
  return { fullName: fullName ?? "", documentType: documentType ?? "", documentDate: documentDate ?? "", fileReference: fileReference ?? "" };
}

const valuesOf = (values: CorrectionValues, landlord: IntakeLandlord): PaperValues => ({ ...shownPaper(landlord), ...values });

const cleaned = ({ fullName, documentType, documentDate, fileReference }: PaperValues): PaperValues => ({
  fullName: cleanText(fullName),
  documentType,
  documentDate,
  fileReference: fileReference.trim(),
});

/** Whether anything is corrected: a correction stops the home, so the same values again are none. */
export function correctionDiffers(values: CorrectionValues, landlord: IntakeLandlord): boolean {
  const [now, before] = [cleaned(valuesOf(values, landlord)), cleaned(shownPaper(landlord))];
  return (Object.keys(now) as (keyof PaperValues)[]).some((field) => now[field] !== before[field]);
}

export const correctionProblems = (values: CorrectionValues, landlord: IntakeLandlord, today: string): CorrectionProblems =>
  paperProblems(valuesOf(values, landlord), today);

/** The body of checked values. */
export function correctionBody(values: CorrectionValues, landlord: IntakeLandlord, block: Pick<IntakeBlock, "version">): LandlordCorrectionInput {
  const paper = cleaned(valuesOf(values, landlord));
  return {
    proofId: landlord.managed?.proofId ?? "",
    landlordVersion: landlord.managed?.landlordVersion ?? 0,
    expectedVersion: block.version ?? 0,
    ...paper,
    documentType: paper.documentType as PaperDocumentType,
  };
}

/** States of the current selection whose evidence is accepted and in force; a stop or a withdrawal ended the others. */
const IN_FORCE: ReadonlySet<PaperOwnerState> = new Set(["CHECKED", "RECHECK_REQUIRED", "PROPERTY_PAUSED"]);
const ENDED: ReadonlySet<PaperOwnerState> = new Set(["CASE_ANSWERED", "WITHDRAWN", "STOPPED"]);

/**
 * What a manager is offered about the evidence of this lead, for the landlord of now alone. The server corrects the evidence of
 * the current selection and nothing else: that of a result behind a newer selection waits for it (P6-D21), and without a number
 * nobody could check the new evidence.
 */
export function correctionView(block: IntakeBlock, landlord: IntakeLandlord): "form" | "noPhone" | "behindResult" | "none" {
  if (block.ownerPath !== "PAPER" || block.gate?.ready !== true || !landlord.managed) return "none";
  if (IN_FORCE.has(paperState(block))) return landlord.phone ? "form" : "noPhone";
  // Accepted evidence of the newer selection itself ended: the record is that one's, and says nothing of the result.
  if (ENDED.has(paperState(block))) return "none";
  const newer = Boolean(block.status) && block.status !== "COMPLETED" && Boolean(block.earlierResult);
  return newer && !(block.readiness?.reasons ?? []).includes("OWNER_NOT_CONFIRMED") ? "behindResult" : "none";
}
