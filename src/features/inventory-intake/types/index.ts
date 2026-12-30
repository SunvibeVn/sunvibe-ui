import type { components } from "@/api/generated/schema";

type Schemas = components["schemas"];

// Inventory intake (property-create intake spec 7). The generated types as they are: a field the contract leaves
// optional may still be absent.

/** The intake of a lead as one viewer reads it; `status` and `version` are null while no current row exists. */
export type IntakeBlock = Schemas["IntakeBlockView"];
export type IntakeStatus = NonNullable<IntakeBlock["status"]>;
export type IntakeOwnerState = NonNullable<IntakeBlock["ownerState"]>;
export type IntakeOwnerCheck = NonNullable<IntakeBlock["ownerCheck"]>;
export type IntakeCaseState = NonNullable<IntakeBlock["caseState"]>;
/** Who says that the home is theirs: an account of the website, or a landlord who signs on paper only (BR-31). */
export type PaperOwner = Schemas["IntakePaperOwner"];
export type PaperOwnerState = NonNullable<PaperOwner["state"]>;
export type PaperDocumentType = NonNullable<PaperOwner["documentType"]>;
export type PaperRefusalReason = NonNullable<PaperOwner["refusalReason"]>;
export type IntakeSource = Schemas["IntakeBlockSource"];
export type IntakeSpace = Schemas["IntakeBlockSpace"];
export type IntakeTerm = Schemas["IntakeBlockTerm"];
export type IntakeTermValue = Schemas["IntakeTermValue"];
export type IntakeAvailabilityRow = Schemas["IntakeBlockAvailability"];
export type IntakeSuspension = Schemas["IntakeBlockSuspension"];

export type IntakeGate = Schemas["IntakeGate"];
export type GateReason = NonNullable<IntakeGate["reasons"]>[number];

export type IntakeReadiness = Schemas["IntakeReadiness"];
export type ReadinessState = NonNullable<IntakeReadiness["state"]>;
export type ReadinessReason = NonNullable<IntakeReadiness["reasons"]>[number];
export type MissingForBrokerage = NonNullable<IntakeReadiness["missingForBrokerage"]>[number];
export type IntakeReadinessUnit = Schemas["IntakeReadinessUnit"];
export type UnitReason = NonNullable<IntakeReadinessUnit["reasons"]>[number];

export type SelectionInput = Schemas["SelectionRequest"];
export type OwnerRequestInput = Schemas["OwnerRequestAsk"];
export type OwnerRequestIssued = Schemas["OwnerRequestIssued"];
export type IntakeTargetInput = Schemas["IntakeTargetRequest"];
export type IntakeMapping = Schemas["IntakeMappingRequest"];
export type IntakeAvailabilityInput = Schemas["IntakeAvailabilityRequest"];
export type IntakeAvailabilityItem = Schemas["IntakeAvailabilityItemRequest"];
export type AvailabilityState = IntakeAvailabilityItem["state"];
export type IntakeCompletionInput = Schemas["IntakeCompletionRequest"];
export type IntakeCompletionResult = Schemas["IntakeCompletionResult"];
export type IntakeRestorationInput = Schemas["IntakeRestorationRequest"];

export type InventorySearchPage = Schemas["InventorySearchPage"];
export type InventorySearchItem = Schemas["InventorySearchItem"];
export type InventorySearchUnit = Schemas["InventorySearchUnit"];
/** Either a property code, or a ward code with free text. */
export type InventorySearchQuery = { propertyCode?: string; wardCode?: string; q?: string; page?: number };

export type IntakePreview = Schemas["IntakePreviewView"];
export type IntakePreviewUnit = Schemas["IntakePreviewUnit"];
export type IntakePreviewTerm = Schemas["IntakePreviewTerm"];
export type NotCarried = NonNullable<IntakePreview["notCarried"]>[number];
export type PreviewWarning = NonNullable<IntakePreview["warnings"]>[number];
export type UnitAvailability = NonNullable<IntakePreviewUnit["availability"]>;

export type OwnerCheckContext = Schemas["OwnerCheckContext"];
export type OwnerCheckSignals = Schemas["OwnerCheckSignals"];
export type OwnerCheckInput = Schemas["OwnerCheckRequest"];
export type OwnerCheckStarted = Schemas["OwnerCheckStarted"];
export type LandlordEvidenceInput = Schemas["LandlordEvidenceRequest"];
export type IntakeLandlord = Schemas["IntakeLandlord"];
/** What is left for the check of a contact after a command on it. */
export type LandlordCheckLeft = Schemas["LandlordCheckLeft"];
export type LandlordLeadPhoneInput = Schemas["LandlordLeadPhoneRequest"];
export type LandlordContactCheckInput = Schemas["LandlordContactCheckRequest"];
export type LandlordCorrectionInput = Schemas["LandlordCorrectionRequest"];
export type LandlordContactInput = Schemas["LandlordContactRequest"];
export type LandlordReleaseInput = Schemas["LandlordPhoneReleaseRequest"];
export type PaperCheckContext = Schemas["PaperCheckContext"];
export type PaperCheckSignals = Schemas["PaperCheckSignals"];
export type PaperCheckInput = Schemas["PaperCheckRequest"];
export type CheckMethod = PaperCheckInput["method"];
export type CheckNumber = NonNullable<PaperCheckInput["numbersUsed"]>[number];
export type LeadSender = PaperCheckInput["leadSentBy"];
export type PaperRefusalInput = Schemas["PaperCheckRefusalRequest"];
export type RefusalLeadSender = PaperRefusalInput["leadSentBy"];
/** What accounts that once confirmed the lead can still do, for a checker alone; it names none of them (PL-49). */
export type AccountConfirmations = Schemas["PaperCheckAccountConfirmations"];
export type AccountConfirmationAnswer = Schemas["PaperCheckAccountAnswer"];
export type OldConfirmationsInput = Schemas["OldConfirmationAnswerRequest"];
export type PaperCancellationInput = Schemas["PaperCheckCancellationRequest"];
/** What this person may record about a landlord who withdraws, and for managers what was recorded before (BR-30). */
export type LandlordWithdrawals = Schemas["LandlordWithdrawalsView"];
export type LandlordStopEntries = Schemas["LandlordStopEntries"];
export type LandlordStopEntry = Schemas["LandlordStopEntry"];
export type LandlordWithdrawalInput = Schemas["LandlordWithdrawalRequest"];
export type WithdrawalChannel = LandlordWithdrawalInput["channel"];
export type WithdrawalInformant = LandlordWithdrawalInput["informant"];
export type LandlordWithdrawalResult = Schemas["LandlordWithdrawalResult"];

export type IntakeSuspensionInput = Schemas["IntakeSuspensionRequest"];
export type IntakeReleaseInput = Schemas["IntakeReleaseRequest"];

export type InventoryCasePage = Schemas["InventoryCasePage"];
export type InventoryCaseItem = Schemas["InventoryCaseItem"];
export type InventoryCase = Schemas["InventoryCaseView"];
export type CaseSignal = NonNullable<InventoryCase["signal"]>;
export type CaseStatus = NonNullable<InventoryCase["status"]>;
export type CaseOutcome = NonNullable<InventoryCase["outcome"]>;
export type CaseDecisionInput = Schemas["CaseDecisionRequest"];
/** One side of a case; `owner` is null for a reader who had a part in either side, and where nobody is asked (PU-6). */
export type CaseOwnerSide = Schemas["InventoryCaseOwnerSide"];
export type CaseOwnerAnswer = Schemas["InventoryCaseOwnerAnswer"];
export type CaseOwner = Schemas["InventoryCaseOwner"];
/** Whether the owners of both sides are one person. */
export type OwnerAnswer = NonNullable<CaseOwnerAnswer["answer"]>;
export type CaseOwnerAnswerInput = Schemas["CaseOwnerAnswerRequest"];

export type OwnerConfirmationList = Schemas["OwnerConfirmationList"];
export type OwnerConfirmationItem = Schemas["OwnerConfirmationItem"];
export type OwnerConfirmationDetails = Schemas["OwnerConfirmationDetails"];
export type OwnerConfirmationSnapshot = Schemas["OwnerRequestSnapshot"];
export type OwnerConfirmInput = Schemas["OwnerConfirmationConfirmRequest"];

export type AssetType = NonNullable<IntakeSource["assetType"]>;
export type RentalScope = NonNullable<IntakeSource["rentalScope"]>;
