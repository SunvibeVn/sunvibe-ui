import type { components, operations } from "@/api/generated/schema";

type Schemas = components["schemas"];

// Listing publication, the create and the two staff reads (listing-publish E06-S1). Every property of these schemas is
// required in the contract and none is nullable (E06S1-P7).

/** The answer of a created listing: its internal id (staff only) and its public code, which never changes. */
export type ListingCreated = Schemas["ListingCreated"];
/** One listing with at most its 20 newest revisions, newest first (E06S1-D17); nothing of it is public. */
export type ListingDetail = Schemas["ListingDetail"];
export type ListingRevisionItem = Schemas["ListingRevisionItem"];
/** The agreement's 20 newest listings and whether the caller may create one now (a hint; the server decides). */
export type AgreementListings = Schemas["AgreementListings"];
export type ListingItem = Schemas["ListingItem"];
export type ListingCreation = Schemas["ListingCreation"];

// Drafting a revision and submitting it for review (listing-publish E06-S2). `ListingDetail.openRevisionNo` is the one
// nullable field of E06-S1's schemas (E06S2-D20); the revision's nullable parts are its texts, its snapshots, its
// submission time, the four option features and the optional parts of the deposit and the fees.

/** One revision with the problems a Draft's submission would answer now (E06S2-D14); no user id. */
export type ListingRevisionDetail = Schemas["ListingRevisionDetail"];
/** The answer of every revision command: the revision's number and status, and the listing's new data version. */
export type ListingRevisionChange = Schemas["ListingRevisionChange"];
/** What a terms snapshot can be taken from now: E05's version in effect and the one waiting to start (E06S2-D14). */
export type ListingTermsSources = Schemas["ListingTermsSources"];
export type ListingTermsSnapshot = Schemas["ListingTermsSnapshot"];
export type ListingTerms = Schemas["ListingTerms"];
export type ListingFee = Schemas["ListingFee"];
export type ListingFeatures = Schemas["ListingFeatures"];
/** One rule a submission refuses: a part and a rule, never the text that matched (E06S2-D7). */
export type ListingRevisionProblem = Schemas["ListingRevisionProblem"];
/** The unit and property fields taken at the submission (E06S2-D12). */
export type ListingUnitSnapshot = Schemas["ListingUnitSnapshot"];
/** The body of a save: the whole title, description and thirteen features (E06S2-D4). */
export type ListingRevisionContentBody = Schemas["ListingRevisionContent"];

// Recording the freshness confirmation (listing-publish E06-S3). The three dates and `latest` are null until a valid
// confirmation or a first record; in `latest` the two answers are set exactly for AVAILABLE and the note is optional.

/** The listing's freshness: the dates, the two flags and the latest record with its private note; no user id. */
export type ListingFreshness = Schemas["ListingFreshness"];
export type ListingFreshnessRecord = Schemas["ListingFreshnessRecord"];
/** The body of a record: no date, the server sets today in Vietnam time (E06S3-D4). */
export type ListingFreshnessRecordRequest = Schemas["ListingFreshnessRecordRequest"];
/** The answer of a record: whether it is a valid confirmation and the listing's new data version. */
export type ListingFreshnessRecorded = Schemas["ListingFreshnessRecorded"];
/** At most 50 listings to reconfirm, oldest confirmation first, and whether more may need it (E06S3-D7). */
export type ListingReconfirmations = Schemas["ListingReconfirmations"];
export type ListingReconfirmationItem = Schemas["ListingReconfirmationItem"];

// The independent review of a submitted revision (listing-publish E06-S4). Nullable: E05's answer, its end date and its
// two terms, the unit's code and availability, the four freshness fields, and the decision's checklist version,
// rejection group and note; the real location's four fields.

/** At most 50 Pending review revisions, oldest submission first, and whether more are waiting (E06S4-D10). */
export type ListingReviewQueue = Schemas["ListingReviewQueue"];
export type ListingReviewQueueItem = Schemas["ListingReviewQueueItem"];
/** What a reviewer reads beside a revision; never the real location (E06S4-D11). */
export type ListingRevisionReview = Schemas["ListingRevisionReview"];
/** The body of a decision: only the chosen outcome's fields (E06S4-D6, E06S4-P10). */
export type ListingRevisionDecisionRequest = Schemas["ListingRevisionDecisionRequest"];
/** A revision's decision with its reasons, private note and the photos it names; no reviewer id (E06S4-D15, E06-S13). */
export type ListingRevisionDecision = Schemas["ListingRevisionDecision"];
/** The unit's real location, opened by an eligible reviewer and logged by the server (E06S4-D12). */
export type ListingUnitLocation = Schemas["ListingUnitLocation"];

// Putting an approved revision live (listing-publish E06-S6). Every property is required; only the publication's `live`
// and `approved` are nullable (both null for a listing read as archived), and the live difference's `live` and `photos`
// (null unless another revision is live; E06-S13). Nothing of these answers is public.

/** The live revision and the Approved revision waiting, each with its display answer, and what the viewer may do. */
export type ListingPublication = Schemas["ListingPublication"];
export type ListingPublicationLive = Schemas["ListingPublicationLive"];
export type ListingPublicationApproved = Schemas["ListingPublicationApproved"];
/** Whether a revision's display conditions hold now: the reasons in their fixed order and E05's groups. */
export type ListingDisplayAnswer = Schemas["ListingDisplayAnswer"];
/** What a revision changes against the live revision, by value (E06S6-D12). */
export type ListingLiveDifference = Schemas["ListingLiveDifference"];
export type ListingLiveRevision = Schemas["ListingLiveRevision"];

// The public data of a revision as it would be published (listing-publish E06-S7, E06S7-D9). Every property is required;
// the unit fields and place names are null before the revision's submission, the terms before a snapshot, the two dates
// without a put live or a valid confirmation. A 200 does not mean the data is or will be public.

/** One revision's public data, the groups of listing-publish BR-14, with the place's names for the staff reader. */
export type ListingPublicPreview = Schemas["ListingPublicPreview"];

// Pause, resume, urgent unpublish and reinstatement (listing-publish E06-S8, E06S8-D10). Every property is required; the
// open pause and takedown and the two revision numbers are nullable (all four null for a listing read as archived), and
// the answer's `wentLiveRevisionNo` (null unless the try put a revision live). The notes are private; no user id.

/** What stops the listing: its effective state, its open records with their notes and what the viewer may do (hints). */
export type ListingStops = Schemas["ListingStops"];
export type ListingStopsPause = Schemas["ListingStopsPause"];
export type ListingStopsTakedown = Schemas["ListingStopsTakedown"];
/** The answer of every stop command: the listing's state after it, its new data version and the revision it put live. */
export type ListingStateChange = Schemas["ListingStateChange"];

// Archiving and the open takedown mark (listing-publish E06-S9, spec section 4). Every property is required; nullable:
// the archive's group, note, time, `bySystem` and state before (which of them is set depends on its answer), a mark's
// actor name, and an earlier listing's unit code, archive and its two fields. The notes are private; no user id.

/** Whether and why a listing is archived, and whether the viewer may archive it (a hint). */
export type ListingArchive = Schemas["ListingArchive"];
/** The body of an archive: the data version, one of the four groups a person gives and the note or none. */
export type ListingArchiveRequest = Schemas["ListingArchiveRequest"];
/** The open takedown marks of a listing: the count an approval checks, and the details only for the reviewing roles. */
export type ListingTakedownMarks = Schemas["ListingTakedownMarks"];
export type ListingTakedownMark = Schemas["ListingTakedownMark"];
/** The earlier listings of the unit and mode, and the property's other units' listings with an open takedown. */
export type ListingEarlierListings = Schemas["ListingEarlierListings"];
export type ListingEarlierListing = Schemas["ListingEarlierListing"];
export type ListingEarlierArchive = Schemas["ListingEarlierArchive"];
export type ListingEarlierTakedown = Schemas["ListingEarlierTakedown"];

// The internal listing list and the listing history (listing-publish E06-S16a, spec section 4). Every property is
// required; nullable: the two `nextCursor`, a row's `agreementEndDate`, and a history row's `revisionNo` and
// `actorName`. No user id, reason or note in either.

/** At most 50 listings of the caller's scope that match every filter, newest first, and the position to load more from. */
export type ListingList = Schemas["ListingList"];
export type ListingListItem = Schemas["ListingListItem"];
/** The seven optional filters of the list and the cursor of the answer before (E06S16a-D5, D4). */
export type ListingListQuery = NonNullable<operations["getListings"]["parameters"]["query"]>;
/** At most 50 rows of a listing's history, newest first, and the cursor of the next page (E06S16a-D6). */
export type ListingHistory = Schemas["ListingHistory"];
export type ListingHistoryItem = Schemas["ListingHistoryItem"];

// The photos of a revision (listing-publish E06-S11, spec section 4). Every property is required; nullable: a photo's
// caption, its photographer's name and its upload deadline (null once the bytes were received). No bytes and no URL.

/**
 * A revision's photos in the Sale's order, the photo permission, the limit and whether the viewer may add one; since
 * E06-S13 also the cover, whether uploads are paused for everybody and whether the images are served.
 */
export type ListingRevisionPhotos = Schemas["ListingRevisionPhotos"];
export type ListingPhotoItem = Schemas["ListingPhotoItem"];
/** The order of every photo of a Draft and its cover, or none yet (E06-S13). */
export type ListingPhotoArrangementRequest = Schemas["ListingPhotoArrangementRequest"];
/** The record of a photo, sent before its bytes; the same upload key with the same body answers the same photo. */
export type ListingPhotoCreateRequest = Schemas["ListingPhotoCreateRequest"];
/** An active staff account a photo may name as its photographer: the user id and the display name only. */
export type ListingPhotographer = Schemas["ListingPhotographer"];

// The staff lookup by code (listing-detail E07-S15b, spec section 3.2). Every property is required; nullable: `listing`
// (null unless `outcome` is FOUND), and the found listing's `propertyType`, `wardName`, `wardType`, `provinceName` and
// `assignedSaleName`. No staff id, real location or line to say.

/** One lookup's answer: FOUND with the listing, NO_MATCH (one answer for every miss) or OWNER_REQUEST_CODE. */
export type ListingCodeLookup = Schemas["ListingCodeLookup"];
export type ListingCodeLookupListing = Schemas["ListingCodeLookupListing"];
