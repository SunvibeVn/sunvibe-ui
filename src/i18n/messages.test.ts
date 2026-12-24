import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { englishSessionTexts } from "@/features/auth/client";
import en from "./messages/en.json";
import vi from "./messages/vi.json";
import { defaultLocale, locales } from "./config";

/** The six property types of intake brief BR-3, in form order, with their labels (G2 D-46, D-47). */
const PROPERTY_TYPE_LABELS = [
  ["HOUSE", "Nhà nguyên căn"],
  ["WHOLE_BUILDING", "Tòa nhà / tòa căn hộ"],
  ["VILLA", "Villa"],
  ["HOMESTAY", "Homestay"],
  ["CONDOTEL", "Condotel (căn hộ khách sạn)"],
  ["APARTMENT", "Căn hộ chung cư"],
];

describe("i18n config", () => {
  it("defaults to Vietnamese; English only for the staff workspace (D-15, C-41)", () => {
    expect(defaultLocale).toBe("vi");
    expect([...locales]).toEqual(["vi", "en"]);
  });
});

describe("vi.json OwnerIntake verbatim brief texts", () => {
  const m = vi.OwnerIntake;

  it("has the BR-12 service-area notice", () => {
    expect(m.serviceArea).toBe("Hiện 43space nhận ký gửi tại TP. Đà Nẵng");
  });

  it("has the BR-12 confirmation text", () => {
    expect(m.success.confirmation).toBe(
      "43space đã nhận thông tin và sẽ liên hệ lại. Thông tin của bạn chưa được đăng công khai.",
    );
  });

  it("has the E-5 rate-limit text", () => {
    expect(m.errors.rateLimited).toBe("Bạn đã gửi quá nhiều lần, vui lòng thử lại sau.");
  });

  it("has the BR-9 consent notice (version owner-intake-2026-10-21, rental only)", () => {
    expect(m.consent.notice).toBe(
      "Tôi đồng ý để Sunvibe lưu và sử dụng thông tin tôi cung cấp (họ tên, số điện thoại, email, địa chỉ, vị trí bất động sản) nhằm liên hệ tư vấn dịch vụ môi giới cho thuê. Thông tin không được đăng công khai khi chưa có sự đồng ý của tôi. Tôi có thể yêu cầu sửa hoặc xóa thông tin bất cứ lúc nào qua email services@sunvibe.vn hoặc hotline 0917579123.",
    );
  });

  it("does not invite owners to sell on the page (Q-14, D-45)", () => {
    expect(m.page.description).not.toMatch(/bán/i);
    expect(m.page.intro).not.toMatch(/bán/i);
  });

  it("offers no sale option in the need select (Q-14, D-45)", () => {
    expect(Object.keys(m.fields.intent.options)).toEqual(["SHORT_TERM_RENT", "LONG_TERM_RENT"]);
  });

  it("has the owner's page description and intro, without land (D-47)", () => {
    const text = "Đăng ký thông tin bất động sản cần cho thuê; 43space sẽ liên hệ tư vấn và hỗ trợ Quý khách.";
    expect(m.page.description).toBe(text);
    expect(m.page.intro).toBe(text);
    expect(m.page.description).not.toMatch(/đất/i);
    expect(m.page.intro).not.toMatch(/đất/i);
  });

  it("offers the six property types of BR-3 in order, with no other or land option (Q-16, D-47)", () => {
    expect(Object.entries(m.fields.propertyType.options)).toEqual(PROPERTY_TYPE_LABELS);
  });

  it("labels the consent checkbox with the BR-1 field name, not a second copy of the notice", () => {
    expect(m.consent.label).toBe("Đồng ý liên hệ");
    expect(m.consent.notice.startsWith(m.consent.label)).toBe(false);
  });

  it("fills the special-zone notice with the ward name instead of a hardcoded one", () => {
    expect(m.map.specialZone).toContain("{name}");
    expect(JSON.stringify(m)).not.toContain("Hoàng Sa");
  });

  it("keeps the map attribution out of the messages (Leaflet renders it as HTML; see src/lib/map/map-tiles.ts)", () => {
    expect(m.map).not.toHaveProperty("attribution");
  });

  it("has the support code with the correlationId placeholder", () => {
    expect(m.errors.supportCode).toBe("Mã hỗ trợ: {correlationId}");
  });
});

describe("vi.json Session verbatim spec §7 texts (W10-46)", () => {
  const m = vi.Session;

  it("has the 401 screen title", () => {
    expect(m.expired.title).toBe("Phiên đăng nhập đã hết hạn");
  });

  it("has the 401 screen body", () => {
    expect(m.expired.body).toBe("Vui lòng đăng nhập lại để tiếp tục.");
  });

  it("has the 401 screen link", () => {
    expect(m.expired.link).toBe("Đăng nhập lại");
  });

  it("has the 403 screen title", () => {
    expect(m.forbidden.title).toBe("Bạn không có quyền truy cập trang này");
  });

  it("has the 403 screen body", () => {
    expect(m.forbidden.body).toBe(
      "Tài khoản của bạn chưa được cấp quyền cho trang này. Hãy liên hệ quản trị viên nếu bạn cần quyền.",
    );
  });

  it("has the 403 screen link", () => {
    expect(m.forbidden.link).toBe("Về trang chủ");
  });

  it("has the inline 403 notice", () => {
    expect(m.forbiddenNotice).toBe("Bạn không có quyền thực hiện thao tác này.");
  });

  it("has the unavailable block title", () => {
    expect(m.unavailable.title).toBe("Không kết nối được máy chủ");
  });

  it("has the unavailable block body", () => {
    expect(m.unavailable.body).toBe("Chưa tải được phiên đăng nhập. Bạn vẫn đang đăng nhập.");
  });

  it("has the unavailable retry button", () => {
    expect(m.unavailable.retry).toBe("Thử lại");
  });

  it("has the unavailable sign-out button", () => {
    expect(m.unavailable.signOutHere).toBe("Đăng xuất trên thiết bị này");
  });

  it("has the 429 text with the {n} seconds placeholder", () => {
    expect(m.unavailable.rateLimited).toBe("Bạn đã thử quá nhiều lần. Vui lòng thử lại sau {n} giây.");
  });

  it("has the loading text", () => {
    expect(m.loading).toBe("Đang tải…");
  });

  it("has the leaving text", () => {
    expect(m.leaving).toBe("Đang chuyển tới trang đăng nhập…");
  });
});

/** Every leaf string of a message tree, with its dotted path. */
function leaves(node: unknown, path = ""): [string, string][] {
  if (typeof node === "string") return [[path, node]];
  if (typeof node !== "object" || node === null) return [];
  return Object.entries(node).flatMap(([key, child]) => leaves(child, path ? `${path}.${key}` : key));
}

/** A message tree read by key, untyped, so that a test can name a key the JSON does not hold yet. */
function tree(node: unknown): Record<string, unknown> {
  return typeof node === "object" && node !== null ? (node as Record<string, unknown>) : {};
}

/** Every dotted key path of a message tree (leaves only). */
function keyPaths(node: unknown): string[] {
  return leaves(node).map(([path]) => path).sort();
}

const VIETNAMESE_LETTER = /[ăâđêôơưàáạảãằắặẳẵầấậẩẫèéẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/i;
const WORKSPACE_NAMESPACES = ["Workspace", "OwnerLeads", "SaleTerritories", "Surveys", "InventoryIntake", "BrokerageAgreement", "ListingPublish"];

describe("TestEnvironment, the banner of every host but www (W35a Task U1)", () => {
  it("vi.json has the D-10 text verbatim", () => {
    expect(vi.TestEnvironment.notice).toBe(
      "Môi trường thử nghiệm của 43space. Chỉ dùng dữ liệu giả; dữ liệu có thể bị xóa bất cứ lúc nào.",
    );
  });

  it("en.json has its plain English equivalent for the English screens (G2 D-48)", () => {
    expect(en.TestEnvironment.notice).toBe(
      "43space test environment. Use fake data only; data may be deleted at any time.",
    );
    expect(keyPaths(en.TestEnvironment)).toEqual(keyPaths(vi.TestEnvironment));
  });
});

describe("en.json, the staff workspace messages (W14-20, W14-21)", () => {
  it("en.json has no Vietnamese letters", () => {
    const vietnamese = leaves(en).filter(([, text]) => VIETNAMESE_LETTER.test(text));
    expect(vietnamese).toEqual([]);
  });

  it("Session keys match in vi and en", () => {
    expect(keyPaths(en.Session)).toEqual(keyPaths(vi.Session));
  });

  it("workspace namespaces only in en", () => {
    expect(Object.keys(en).sort()).toEqual([...WORKSPACE_NAMESPACES, "Session", "TestEnvironment", "NotFound", "SiteError", "SiteFooter"].sort());
    for (const namespace of WORKSPACE_NAMESPACES) expect(vi).not.toHaveProperty(namespace);
  });

  it("vi.json has the public workspace entry link", () => {
    expect(vi.WorkspaceEntry.link).toBe("Khu làm việc");
  });

  it("takes the English Session texts from englishSessionTexts, no third wording", () => {
    const s = en.Session;
    expect({
      loading: s.loading,
      leaving: s.leaving,
      expiredTitle: s.expired.title,
      expiredBody: s.expired.body,
      expiredLink: s.expired.link,
      unavailableTitle: s.unavailable.title,
      unavailableBody: s.unavailable.body,
      rateLimited: s.unavailable.rateLimited,
      retry: s.unavailable.retry,
      signOutHere: s.unavailable.signOutHere,
      logoutFailed: s.logoutFailed,
      tryAgain: s.tryAgain,
    }).toEqual(englishSessionTexts);
  });

  it("has English 403 texts", () => {
    expect(en.Session.forbidden.title).toBe("You don't have access to this page");
    expect(en.Session.forbidden.link).toBe("Back to home");
    expect(en.Session.forbiddenNotice).toBe("You don't have permission to do this.");
  });
});

describe("NotFound and SiteError, the error pages (marketing-landing SV-250)", () => {
  it("notFoundTexts_viAndEn_verbatim", () => {
    expect(vi.NotFound).toEqual({
      title: "Không tìm thấy trang",
      message: "Đường dẫn có thể không đúng, hoặc trang không còn trên 43space.",
      home: "Về trang chủ",
    });
    expect(en.NotFound).toEqual({
      title: "Page not found",
      message: "The link may be wrong, or the page is no longer on 43space.",
      home: "Back to home",
    });
  });

  it("siteErrorMessages_viAndEn_verbatim", () => {
    expect(vi.SiteError).toEqual({
      title: "Đã có lỗi xảy ra",
      message: "Trang chưa tải được. Vui lòng thử lại sau ít phút.",
      retry: "Thử lại",
      home: "Về trang chủ",
    });
    expect(en.SiteError).toEqual({
      title: "Something went wrong",
      message: "The page could not be loaded. Please try again in a few minutes.",
      retry: "Try again",
      home: "Back to home",
    });
  });

  it("errorPageTexts_viAndEn_sameKeys", () => {
    expect(keyPaths(en.NotFound)).toEqual(keyPaths(vi.NotFound));
    expect(keyPaths(en.SiteError)).toEqual(keyPaths(vi.SiteError));
  });
});

describe("no workspace file reads vi.json (W14-20)", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const dirs = ["features/owner-leads", "features/surveys", "features/lead-shared", "features/workspace", "features/inventory-intake", "features/brokerage-agreement", "features/listing-publish", "app/(workspace)"];
  const allowed = new Set([path.join("features", "workspace", "components", "workspace-link.tsx")]);

  function files(dir: string): string[] {
    return readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
      const relative = path.join(dir, entry.name);
      if (entry.isDirectory()) return files(relative);
      return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) ? [path.normalize(relative)] : [];
    });
  }

  it("no workspace source imports vi.json or uses WorkspaceEntry", () => {
    const offenders = dirs
      .flatMap(files)
      .filter((file) => !allowed.has(file))
      .filter((file) => /messages\/vi\.json|WorkspaceEntry/.test(readFileSync(path.join(root, file), "utf8")));
    expect(offenders).toEqual([]);
  });

  it("workspace files read only en.json namespaces (no vi-only namespace)", () => {
    const namespaces = new Set(Object.keys(en));
    const offenders = dirs
      .flatMap(files)
      .filter((file) => !allowed.has(file))
      .flatMap((file) =>
        [...readFileSync(path.join(root, file), "utf8").matchAll(/(?:useTranslations|getTranslations)\(\s*"([^".]+)/g)]
          .map((match) => match[1])
          .filter((namespace) => !namespaces.has(namespace))
          .map((namespace) => `${file}: ${namespace}`),
      );
    expect(offenders).toEqual([]);
  });
});

describe("en.json OwnerLeads texts of spec 5.5", () => {
  const m = en.OwnerLeads;

  it("has the status labels of C-45", () => {
    expect(m.status).toEqual({
      NEW: "Unassigned",
      ASSIGNED: "Assigned",
      CONTACTED: "Contacted",
      SURVEY_SCHEDULED: "Survey Scheduled",
      QUALIFIED: "Qualified",
      ON_HOLD: "On Hold",
      DUPLICATE: "Duplicate",
      REJECTED: "Declined",
      WITHDRAWN: "Owner Withdrawn",
    });
  });

  it("has the page titles (generic, no name or code, BR-2)", () => {
    expect(m.title).toBe("SUPPLY LEADS");
    expect(m.detail.title).toBe("Lead");
  });

  it("has the intents, property types, ward types and activities", () => {
    expect(m.intent).toEqual({
      SHORT_TERM_RENT: "Short-term rental",
      LONG_TERM_RENT: "Long-term rental",
      SALE: "Sale",
    });
    expect(m.propertyType).toEqual({
      HOUSE: "House",
      WHOLE_BUILDING: "Whole building",
      VILLA: "Villa",
      HOMESTAY: "Homestay",
      CONDOTEL: "Condotel",
      APARTMENT: "Apartment",
    });
    expect(m.wardType).toEqual({ WARD: "Ward", COMMUNE: "Commune", SPECIAL_ZONE: "Special zone" });
    expect(m.activity).toEqual({
      SUBMITTED: "Owner submitted the form",
      AUTO_ASSIGNED: "Auto-assigned by ward",
      ASSIGNED: "Assigned",
      REASSIGNED: "Reassigned",
      STATUS_CHANGED: "Status changed",
      NOTE_ADDED: "Note",
      SURVEY_BOOKED: "Survey booked",
      SURVEY_CHANGED: "Survey changed",
      SURVEY_CONFIRMED: "Owner confirmation recorded",
      SURVEY_UNCONFIRMED: "Owner confirmation removed",
      SURVEY_CANCELLED: "Survey cancelled",
      SURVEY_VISITED: "Site visit recorded",
      SURVEY_RESUMED: "Survey resumed",
      INTENT_CHANGED: "Requirement changed",
      CHECKLIST_STARTED: "Checklist started",
      CHECKLIST_TAKEN_OVER: "Checklist taken over",
      CHECKLIST_SAVED: "Checklist saved",
      CHECKLIST_MEDIA_ADDED: "Photo added",
      CHECKLIST_MEDIA_REMOVED: "Photo removed",
      CHECKLIST_SUBMITTED: "Checklist submitted",
      CHECKLIST_REVISION_STARTED: "Revision started",
      CHECKLIST_REVIEWED: "Checklist reviewed",
      REQUALIFICATION_MARKED: "Survey requalified",
      INVENTORY_INTAKE_COMPLETED: "Inventory intake completed",
      INVENTORY_INTAKE_SUSPENDED: "Inventory intake suspended",
      INVENTORY_INTAKE_RESTORED: "Inventory intake restored",
    });
  });

  it("has the list texts", () => {
    expect(m.tabs.mine).toBe("My Leads");
    expect(m.tabs.all).toBe("All Leads");
    expect(m.filters.showClosed).toBe("Show closed leads");
    expect(m.list.possibleDuplicate).toBe("Potential Duplicate");
  });

  it("has the former-holder labels (C-34)", () => {
    expect(m.filters.assigneeFormer).toBe("{name} (no longer takes leads)");
    expect(m.filters.assigneeOther).toBe("Other staff member");
  });

  it("has the history actors (BR-8) and the picker roles", () => {
    expect(m.history.actorOwner).toBe("Owner");
    expect(m.history.actorSystem).toBe("System");
    expect(m.history.actorUnknown).toBe("Unknown");
    expect(m.role).toEqual({ SALE: "Sale", SALE_LEADER: "Sale leader" });
  });

  it("has the error texts of 5.5", () => {
    expect(m.errors.concurrent.startsWith("Someone else just updated this lead.")).toBe(true);
    expect(m.errors.leadNotFound).toBe("Lead not found, or you can no longer see it.");
    expect(m.errors.supportCode).toBe("Support code: {correlationId}");
  });

  it("has the price unit suffixes (A-10)", () => {
    expect(m.priceUnit).toEqual({ NIGHT: "/night", MONTH: "/month", TOTAL: " (sale price)" });
  });
});

describe("en.json OwnerLeads.bulkAssign texts (acquisition-owner-lead-bulk-assign spec 6.4)", () => {
  const t = createTranslator({ locale: "en", messages: en, namespace: "OwnerLeads.bulkAssign" });

  it("has every text of the table, word for word", () => {
    expect(en.OwnerLeads.bulkAssign).toEqual({
      selectAll: "Select all open leads on this page",
      selectLead: "Select {code}",
      selected: "{count, plural, one {# lead selected} other {# leads selected}}",
      assign: "Assign selected",
      clear: "Clear selection",
      title: "{count, plural, one {Assign # lead} other {Assign # leads}}",
      noteHint: "Optional. Saved in the history of each lead that is assigned.",
      summary: "{count, plural, one {# lead} other {# leads}} will be assigned to {name}.",
      heldByOthers:
        "{count, plural, =0 {None of them is held by someone else.} one {# of them is held by someone else now, who loses access to it at once.} other {# of them are held by someone else now. Those people lose access at once.}}",
      surveyMoves:
        "{count, plural, one {# of them is in Survey Scheduled: if its survey is still scheduled, the survey moves to {name} and any owner confirmation is removed.} other {# of them are in Survey Scheduled: a survey still scheduled moves to {name} and any owner confirmation is removed.}}",
      resultTitle: "Assignment result",
      totals: "{assigned} assigned · {unchanged} unchanged · {notAssigned} not assigned",
      outcome: {
        ASSIGNED: "Assigned",
        ALREADY_ASSIGNED: "No change: already held by this person",
        STALE: "Not assigned: someone else just updated this lead",
        CLOSED: "Not assigned: the lead is closed",
        NOT_FOUND: "Not assigned: lead not found, or you can no longer see it",
        other: "Not assigned",
      },
      retryHint: "To try again, select the leads that were not assigned in the reloaded list.",
      unknownResult:
        "We could not tell whether the leads were assigned. The list has been reloaded: check it before you try again. Your note is kept.",
      conflict:
        "The leads changed while they were being assigned, so none was assigned. The list has been reloaded. Your note is kept.",
      // A refusal whose dialog was closed before the answer came (R-4, SV-297), 2026-12-22.
      refused: "No lead was assigned. Your note is kept.",
      ineligible: "This person no longer takes leads.",
    });
  });

  it("formats the survey line in the singular and the plural, with the Survey Scheduled label (D-9)", () => {
    const one = t("surveyMoves", { count: 1, name: "Lan Nguyen" });
    const three = t("surveyMoves", { count: 3, name: "Lan Nguyen" });
    expect(one).toBe(
      "1 of them is in Survey Scheduled: if its survey is still scheduled, the survey moves to Lan Nguyen and any owner confirmation is removed.",
    );
    expect(three).toBe(
      "3 of them are in Survey Scheduled: a survey still scheduled moves to Lan Nguyen and any owner confirmation is removed.",
    );
    for (const text of [one, three]) expect(text).toContain(en.OwnerLeads.status.SURVEY_SCHEDULED);
  });

  it("formats the counts, the summary and the totals", () => {
    expect(t("selected", { count: 1 })).toBe("1 lead selected");
    expect(t("selected", { count: 2 })).toBe("2 leads selected");
    expect(t("title", { count: 2 })).toBe("Assign 2 leads");
    expect(t("summary", { count: 2, name: "Lan Nguyen" })).toBe("2 leads will be assigned to Lan Nguyen.");
    expect(t("heldByOthers", { count: 0 })).toBe("None of them is held by someone else.");
    expect(t("heldByOthers", { count: 2 })).toBe(
      "2 of them are held by someone else now. Those people lose access at once.",
    );
    expect(t("totals", { assigned: 1, unchanged: 0, notAssigned: 1 })).toBe("1 assigned · 0 unchanged · 1 not assigned");
  });

  it("has no text that reads like the list total, which the E2E helpers wait for", () => {
    const listTotal = /^[\d,]+ leads?$/;
    const keys = leaves(en.OwnerLeads.bulkAssign).map(([key]) => key);
    const offenders = [1, 2, 21].flatMap((count) =>
      keys
        .map((key) =>
          t(key as Parameters<typeof t>[0], {
            count,
            name: "Lan Nguyen",
            code: "SV-E2EA-AA2A",
            assigned: count,
            unchanged: count,
            notAssigned: count,
          }),
        )
        .filter((text) => listTotal.test(text)),
    );
    expect(offenders).toEqual([]);
  });
});

describe("en.json Workspace texts", () => {
  const m = en.Workspace;

  it("has the shell and menu names (C-42, C-43, A-4)", () => {
    expect(m.title).toBe("Workspace");
    expect(m.menu.ownerLeads).toBe("SUPPLY LEADS");
    expect(m.menu.territories).toBe("TERRITORIES");
    expect(m.header.signOut).toBe("Sign Out");
  });

  it("has no public entry link or account card (they live outside the workspace)", () => {
    expect(m).not.toHaveProperty("link");
    expect(m).not.toHaveProperty("accountCard");
  });

  // design-system-foundation DSF-D18: the top bar's brand item is the name 43Space, its link named after it.
  it("workspaceTexts_homeLink43Space", () => {
    expect(m.header.home).toBe("43space home");
  });
});

describe("en.json SaleTerritories texts", () => {
  const m = en.SaleTerritories;

  it("has the page title", () => {
    expect(m.title).toBe("TERRITORIES");
  });

  it("has the C-40 flag and the empty holder", () => {
    expect(m.holder.ineligible).toBe("No longer receives leads: new leads go to the unassigned queue");
    expect(m.holder.none).toBe("Not assigned");
  });

  it("states that a change applies to new leads only (US-8 AC-3)", () => {
    expect(m.newLeadsOnly).toContain("new leads");
  });
});

describe("en.json survey texts (survey-schedule spec 6.6, D-48)", () => {
  const s = en.OwnerLeads.survey;

  it("has the spec 6.6 wording", () => {
    expect(s.kind).toEqual({ FIRST: "Survey", RESURVEY: "Re-survey" });
    expect(s.confirmation.confirmed).toBe("Owner confirmed");
    expect(s.confirmation.notConfirmed).toBe("Not confirmed by the owner");
    expect(s.confirmation.needsReconfirmation).toBe("Needs reconfirmation");
    expect(s.confirmation.cause).toEqual({
      TIME_CHANGED: "time changed",
      LOCATION_CHANGED: "place changed",
      REASSIGNED: "lead reassigned",
      USER: "confirmation removed",
    });
    expect(s.cancelReason).toEqual({
      OWNER_CANCELLED: "Owner cancelled",
      STAFF_CANCELLED: "Staff cancelled",
      OWNER_ABSENT: "Owner not present",
      NO_ACCESS: "Could not get in",
      OTHER: "Other",
      LEAD_ON_HOLD: "Lead put on hold",
      LEAD_CLOSED: "Lead closed",
      INTENT_CHANGED: "Requirement changed",
    });
    expect(s.visit.recordKind).toEqual({ OWN: "Recorded by the surveyor", PROXY: "Recorded by a manager" });
    expect(s.cannotBePerformed).toBe("Cannot be performed: reassign the lead");
    expect(s.form.reminder).toBe("Do not write door codes, passwords or phone numbers");
    expect(s.errors.alreadyScheduled).toBe("This lead already has a scheduled survey.");
    expect(s.errors.notAllowed).toBe("A survey cannot be booked for this lead now.");
    expect(s.errors.noCurrentVisit).toBe("There is no visit to resume.");
    expect(s.errors.performerMismatch).toBe("This person did not hold the appointment at that time.");
    expect(s.errors.surveyorIneligible).toBe("The assignee can no longer take leads. Reassign the lead first.");
    expect(s.errors.nothingChanged).toBe("Nothing changed.");
  });

  it("has no Vietnamese letters (the workspace is English)", () => {
    const texts: string[] = [];
    const collect = (node: unknown): void => {
      if (typeof node === "string") texts.push(node);
      else if (node !== null && typeof node === "object") Object.values(node).forEach(collect);
    };
    collect(s);
    for (const text of texts) expect(text, text).not.toMatch(/[ăâđêôơưàáạảãèéẹẻẽìíịỉĩòóọỏõùúụủũỳýỵỷỹ]/i);
  });
});

describe("vi.json ListingDetail, the public listing page (listing-detail E07-S1)", () => {
  const m = vi.ListingDetail;

  it("listingDetailTexts_br6Verbatim", () => {
    expect(m.notFound).toEqual({
      title: "Không tìm thấy tin đăng",
      message: "Đường dẫn có thể không đúng, hoặc tin không còn hiển thị trên Sunvibe.",
      home: "Về trang chủ",
    });
    expect(m.error).toEqual({
      title: "Đã có lỗi xảy ra",
      message: "Trang tạm thời chưa tải được. Vui lòng thử lại sau ít phút.",
      retry: "Thử lại",
      home: "Về trang chủ",
    });
  });

  it("listingDetailTexts_propertyTypesAreTheIntakeLabels", () => {
    expect(Object.entries(m.propertyTypes)).toEqual(PROPERTY_TYPE_LABELS);
  });

  it("listingDetailTexts_wardKinds", () => {
    expect(m.wardTypes).toEqual({ WARD: "Phường", COMMUNE: "Xã", SPECIAL_ZONE: "Đặc khu" });
  });

  it("listingDetailTexts_noVerifiedOwnerOrAvailabilityClaim", () => {
    // Listing BR-11's whole list plus "bảo đảm", and "còn trống": only the brief's KT-3 and its third point say the
    // unit is free, each with its date or its limit (E07S3-D14, LE-U6).
    const claim =
      /đã kiểm chứng|đã xác minh|xác thực|verified|chính chủ|uy tín|an toàn|đảm bảo|bảo đảm|cam kết|100%|còn trống/gi;
    const claims = leaves(m).filter(([, text]) => new RegExp(claim.source, "i").test(text));
    expect(claims.map(([key]) => key)).toEqual([
      "checks.confirmed",
      "checks.unchecked.availability",
      "trustPolicy.kt3.what",
      "trustPolicy.kt3.notMeaning",
    ]);
    for (const [key, text] of claims) {
      expect([...text.matchAll(claim)].map((match) => match[0].toLowerCase()), key).toEqual(["còn trống"]);
    }
  });

  it("listingDetailTexts_checksVerbatim", () => {
    // Spec 6.3: the brief's words (BR-2 group 8, BR-4, BR-5), the company named 43Space ([owner 2026-12-13]).
    expect(tree(m).checks).toEqual({
      title: "43space đã kiểm tra",
      surveyed:
        "Nhân viên 43space đã đến xem căn tận nơi ngày {date}; biên bản khảo sát do một nhân viên khác của 43space duyệt.",
      agreement:
        "Người cho thuê đã ký thỏa thuận cho 43space quảng cáo căn này và đã xác nhận giá thuê, tiền cọc và đủ các khoản phí bắt buộc ghi trên trang; một quản lý của 43space đã đối chiếu với văn bản đã ký.",
      confirmed: "Người cho thuê xác nhận với nhân viên 43space là căn còn trống, ngày {date}.",
      uncheckedTitle: "43space chưa kiểm tra",
      unchecked: {
        ownership: "Giấy tờ sở hữu và quyền cho thuê theo pháp luật của người cho thuê.",
        condition: "Hiện trạng căn sau ngày nhân viên 43space đến xem.",
        availability:
          "Căn còn trống sau ngày người cho thuê xác nhận: người cho thuê vẫn có thể tự cho thuê hoặc nhờ bên khác.",
        broker: "43space là bên môi giới, không phải chủ căn.",
      },
      warningTitle: "Cảnh báo",
      warning:
        "43space không thu phí môi giới của người thuê và không giữ tiền cọc hay tiền thuê. Không ai được nhân danh 43space đòi bạn chuyển tiền. Chỉ đặt cọc sau khi đã xem căn tận nơi và ký hợp đồng thuê bằng văn bản với người cho thuê. Nếu có người đòi bạn chuyển tiền trước, hãy báo ngay cho 43space.",
    });
    expect(tree(m).contact).toEqual({
      line: "Cần hỏi về căn này? Gọi 43space: {channel} ({hours}). Khi gọi, đọc mã tin: {code}.",
      call: "Gọi 43space",
      trustLink: "43space kiểm tra những gì?",
    });
  });

  it("listingDetailTexts_trustPolicyVerbatim", () => {
    // Spec 6.4: BR-13's eight parts; parts 1, 2, 5 and 6 and the headings are the spec's wording (E07S3-D14).
    expect(tree(m).trustPolicy).toEqual({
      title: "Chính sách niềm tin",
      description: "Những điều 43space kiểm tra và chưa kiểm tra trên mỗi tin cho thuê.",
      brokerTitle: "43space là bên môi giới",
      broker:
        "43space là bên môi giới cho thuê, không phải chủ căn. Trang tin của 43space không gắn nhãn chung nào nói rằng tin đã được 43space chứng nhận hay người cho thuê là chủ căn: một nhãn như vậy nói nhiều hơn những gì 43space đã kiểm, 43space không xác minh quyền sở hữu căn, và một nhãn chung dễ bị người giả làm chủ căn lợi dụng. Thay vào đó, mỗi trang tin ghi từng điều 43space đã kiểm tra, ai kiểm theo vai trò, ngày nào, và những điều 43space chưa kiểm tra.",
      checksTitle: "43space đã kiểm tra những gì",
      checksIntro:
        'Trên mỗi trang tin, mục "43space đã kiểm tra" chỉ có các câu dưới đây. Một câu chỉ hiện khi nguồn của nó còn đúng lúc trang được dựng; ngày luôn là ngày cụ thể theo giờ Việt Nam.',
      whatLabel: "Điều đã kiểm",
      whoLabel: "Ai kiểm",
      dateLabel: "Ngày hiện trên trang",
      notMeaningLabel: "Không có nghĩa là",
      kt1: {
        what: "Nhân viên 43space đã đến tận nơi xem căn.",
        who: "Nhân viên đi khảo sát; một nhân viên khác của 43space duyệt biên bản khảo sát.",
        date: "Ngày nhân viên đến xem căn, trong lần khảo sát gần nhất có biên bản được duyệt.",
        notMeaning: "43space không kiểm tra pháp lý của căn, và không hứa hiện trạng căn sau ngày đó.",
      },
      kt2: {
        what: "Người cho thuê đã ký thỏa thuận cho 43space quảng cáo căn và đã xác nhận giá thuê, tiền cọc và đủ các khoản phí bắt buộc.",
        who: "Nhân viên phụ trách ghi lại văn bản giấy mà người cho thuê và 43space đã ký; một quản lý độc lập của 43space (không phải người soạn thỏa thuận, người ghi văn bản hay nhân viên phụ trách) xem bản gốc, đối chiếu từng điều khoản và gọi điện cho người cho thuê trước khi cho phép quảng cáo. Người cho thuê không xác nhận gì trên website.",
        date: "Không có ngày: ngày ký và chi tiết của văn bản không công khai.",
        notMeaning:
          "43space không xác minh người cho thuê có quyền sở hữu căn theo pháp luật và không kết luận thỏa thuận hợp lệ theo pháp luật. Đây không phải xác nhận trực tuyến, chữ ký hay đồng ý điện tử của người cho thuê, và 43space không nói gì về giá trị pháp lý của văn bản giấy hay của bản ghi do nhân viên làm.",
      },
      kt3: {
        what: "Người cho thuê xác nhận với nhân viên 43space là căn còn trống.",
        who: "Nhân viên 43space phụ trách tin ghi lại lời người cho thuê.",
        date: "Ngày của lần xác nhận gần nhất.",
        notMeaning: "43space không hứa căn còn trống vào lúc bạn liên hệ.",
      },
      kt4: {
        what: "Ảnh do nhân viên 43space chụp tại căn.",
        who: "Nhân viên 43space chụp ảnh tại căn; câu này chỉ có khi 43space đã ghi người chụp và ngày chụp.",
        date: "Ngày chụp sớm nhất trong các ảnh đang hiện.",
        notMeaning: "Ảnh không cho biết hiện trạng căn hôm nay.",
      },
      uncheckedTitle: "43space chưa kiểm tra",
      warningTitle: "Cảnh báo",
      reportTitle: "Cách báo 43space một vấn đề của tin",
      reportSet:
        "Nếu thấy một tin có thông tin sai, căn đã cho thuê, hoặc có người đòi bạn chuyển tiền, hãy gọi kênh của 43space ở dưới và đọc mã tin ghi trên trang tin.",
      reportUnset:
        "Nếu thấy một tin có điều đáng ngờ, nhất là khi có người đòi bạn chuyển tiền trước, hãy làm theo lời cảnh báo ở trên.",
      handlingTitle: "43space làm gì khi được báo",
      handling: "43space không tự gỡ một tin chỉ vì một lời báo. Khi có căn cứ, 43space gỡ khẩn tin ngay.",
      channelTitle: "Kênh liên hệ của 43space",
      channel: "Gọi 43space: {channel} ({hours}).",
      version: "Chính sách niềm tin, phiên bản 14/11/2026",
    });
  });

  it("listingDetailTexts_sliceTexts_43SpaceNeverSunvibe", () => {
    // S3-AC-24: every text the slice adds names 43Space and never "Sunvibe". Scoped to these keys:
    // ListingDetail.notFound.message keeps "Sunvibe" until SV-369.
    const search = tree(tree(vi).ListingSearch);
    const texts = [
      ...leaves(tree(m).checks, "checks"),
      ...leaves(tree(m).contact, "contact"),
      ...leaves(tree(m).trustPolicy, "trustPolicy"),
      ...leaves(tree(search.home).trustLink, "ListingSearch.home.trustLink"),
    ];
    expect(texts.length).toBeGreaterThan(40);
    for (const [key, text] of texts) expect(text, key).not.toMatch(/sunvibe/i);
    const named = Object.fromEntries(texts);
    for (const key of ["checks.title", "checks.uncheckedTitle", "contact.call", "contact.trustLink"]) {
      expect(named[key], key).toContain("43space");
    }
  });

  it("listingDetailTexts_vietnameseOnly", () => {
    expect(en).not.toHaveProperty("ListingDetail");
  });
});

describe("vi.json ListingSearch, the home page list (listing-search E07-S13 spec section 5, E07S13-D17)", () => {
  const all: Record<string, unknown> = vi;
  const m = all.ListingSearch;

  it("listingSearch_texts_exactWords", () => {
    expect(m).toEqual({
      home: {
        // listing-search E07-S9 spec 6.2 (US-11 AC-1): the block's title, without "dài hạn".
        title: "Tin cho thuê",
        trustLink: "43space kiểm tra những gì?",
        loading: "Đang tải danh sách tin…",
        count: "{count, number} tin",
        countCapped: "Hơn 1.000 tin",
        order: "Xếp theo: Ngày xác nhận gần nhất",
        empty: "Hiện chưa có tin cho thuê nào.",
        failed: "Chưa tải được danh sách tin. Vui lòng thử lại sau ít phút.",
        retry: "Thử lại",
        pastEnd: "Trang này không còn tin.",
        firstPage: "Về trang đầu",
        capNote: "Chỉ xem được 1.000 tin đầu ở đây.",
        previous: "Trang trước",
        next: "Trang sau",
        // listing-search E07-S9 spec 6.2: the pager's name, the prototype's.
        pages: "Phân trang căn hộ",
        pageSummary: "Trang {page}/{total}",
        // listing-search E07-S8 spec 6.2 (BR-18).
        seeAll: "Xem tất cả và lọc tin",
        // listing-search E07-S9 spec 6.2 (BR-4; Q-3 rows 3 and 5): "Sắp xếp:" with its three names, and "Xóa bộ lọc".
        sort: "Sắp xếp:",
        sortLatest: "Mới nhất",
        sortRentAsc: "Giá thấp đến cao",
        sortRentDesc: "Giá cao đến thấp",
        clear: "Xóa bộ lọc",
        // listing-search E07-S9 spec 3.4, 6.2 (US-11 AC-3, AC-4, BR-15, BR-16; Q-3 rows 3 and 4): the results row's count,
        // the no-match sentence and the advice under the cap sentence.
        found: "Tìm thấy {count, number} căn hộ",
        foundCapped: "Tìm thấy hơn 1.000 căn hộ",
        noMatch: "Chưa có căn hộ phù hợp. Hãy thử khu vực hoặc mức giá khác.",
        capNarrow: "Hãy chọn khu vực hoặc khoảng giá để thu hẹp.",
        // listing-search E07-S9 spec 6.2 (E07S9-D15; the prototype's words for status and statusNone; ASSUMPTION: the
        // other three): the hidden status line.
        status: "{count, number} căn hộ. Trang {page} trên {total}.",
        statusNone: "Không có căn hộ phù hợp.",
        statusCapped: "Hơn 1.000 căn hộ. Trang {page} trên {total}.",
        statusPastEnd: "{count, number} căn hộ. Trang này không còn tin.",
        statusFailed: "Chưa tải được danh sách tin.",
      },
      card: {
        noPhoto: "Chưa có ảnh",
        confirmed: "Người cho thuê xác nhận còn trống ngày {date}",
        // listing-search E07-S9 spec 6.2 (BR-7): the card's figures, conditions, rent unit, link and accessible names.
        area: "{area} m²",
        bedrooms: "{count} phòng ngủ",
        bathrooms: "{count} phòng tắm",
        noSharedLandlord: "Không chung chủ",
        flexibleHours: "Giờ giấc tự do",
        petsAllowed: "Cho phép thú cưng",
        rentUnit: "vnd/tháng",
        details: "Xem chi tiết",
        open: "Xem chi tiết {title}",
        code: "Mã căn hộ {code}",
        figures: "Thông số căn hộ",
        conditions: "Điều kiện sinh hoạt",
      },
      // listing-search E07-S8 spec 6.2: the search page (BR-3, BR-4, BR-5, BR-6, BR-8, BR-9, BR-10; ASSUMPTION texts of
      // E07S8-D13 from `filters` on).
      search: {
        // listing-search E07-S9 spec 6.2 (BR-8): the titles, and the rent chip in its three forms.
        title: "Tin cho thuê",
        titleProvince: "Tin cho thuê tại {province}",
        titleWard: "Tin cho thuê tại {ward}, {province}",
        rentChipFrom: "Giá từ {from}",
        rentChipTo: "Giá đến {to}",
        rentChipBoth: "Giá từ {from} đến {to}",
        // listing-search E07-S9 spec 6.2 (US-3, BR-3; ASSUMPTION: rentFrom, rentTo): the price group and its notice.
        rent: "Giá thuê mỗi tháng, chưa gồm phí bắt buộc khác",
        rentFrom: "Từ",
        rentTo: "Đến",
        rentIgnored: "Khoảng giá không hợp lệ nên đã được bỏ qua.",
        pageTitle: "{title} | 43space",
        trustLink: "43space kiểm tra những gì?",
        sortLatest: "Ngày xác nhận gần nhất",
        sortRentAsc: "Giá thấp đến cao",
        sortRentDesc: "Giá cao đến thấp",
        clearAll: "Xóa mọi bộ lọc",
        count: "{count, number} tin",
        countCapped: "Hơn 1.000 tin",
        capNote: "Chỉ xem được 1.000 tin đầu. Hãy thêm bộ lọc để thu hẹp kết quả.",
        empty: "Không có tin nào khớp bộ lọc của bạn.",
        emptyAll: "Hiện chưa có tin cho thuê nào trên 43space.",
        province: "Tỉnh/thành",
        wards: "Xã/phường",
        previous: "Trang trước",
        next: "Trang sau",
        filters: "Bộ lọc",
        provinceAll: "Mọi tỉnh/thành",
        wardsHint: "Chọn tối đa 10 xã/phường.",
        wardsNeedProvince: "Chọn tỉnh/thành trước để chọn xã/phường.",
        apply: "Áp dụng",
        sort: "Xếp theo",
        applied: "Bộ lọc đang áp",
        remove: "Bỏ bộ lọc {label}",
        pages: "Các trang kết quả tìm kiếm",
        pageSummary: "Trang {page}/{total}",
        pageLabel: "Trang {page}",
      },
      // listing-search E07-S8 spec 6.2: the home form (BR-12, V9-19 5.3; ASSUMPTION: label, provinceEmpty, wardEmpty).
      homeForm: {
        // listing-search E07-S9 spec 6.2 (ASSUMPTION: the form's accessible name, without "dài hạn").
        label: "Tìm căn hộ cho thuê",
        province: "Tỉnh/thành",
        provinceEmpty: "Chọn tỉnh/thành",
        ward: "Xã/phường",
        wardEmpty: "Chọn xã/phường",
        // listing-search E07-S9 spec 6.2 (BR-3, BR-20, LS-27): "Khu vực", a whole province in it with two provinces or
        // more, and "Khoảng giá" with its four ranges.
        area: "Khu vực",
        areaEmpty: "Lựa chọn khu vực",
        areaProvince: "Cả {province}",
        price: "Khoảng giá",
        priceEmpty: "Lựa chọn khoảng giá",
        range1: "Dưới 5 triệu/tháng",
        range2: "5 – 8 triệu/tháng",
        range3: "8 – 12 triệu/tháng",
        range4: "Trên 12 triệu/tháng",
        submit: "Tìm kiếm",
      },
      // listing-search E07-S8 spec 6.2 (ASSUMPTION, BR-12's name for a link to the search page).
      notFound: {
        searchLink: "Tìm căn thuê",
      },
    });
  });

  it("listingSearch_texts_noForbiddenWords", () => {
    const texts = leaves(m);
    expect(texts).toHaveLength(18 + 37 + 3 + 1 + 12 + 4 + 13 + 9);
    const claims = texts.filter(([, text]) =>
      /đã kiểm chứng|chính chủ|đã xác minh|còn trống ngay|vào ở ngay|sẵn sàng/i.test(text),
    );
    expect(claims).toEqual([]);
  });

  it("listingSearch_viOnly_enHasNone", () => {
    expect(vi).toHaveProperty("ListingSearch");
    expect(en).not.toHaveProperty("ListingSearch");
  });
});

describe("vi.json Home, the V9-19 home page (marketing-landing home V9-19 spec 2.1 to 2.3)", () => {
  const all: Record<string, unknown> = vi;

  it("home_texts_exactWords", () => {
    expect(all.Home).toEqual({
      hero: {
        label: "Khám phá không gian sống",
        eyebrow: "43space",
        titleStart: "Tìm không gian phù hợp tại Đà Nẵng",
        titleEnd: "nhanh chóng và dễ dàng",
        previous: "Ảnh trước",
        next: "Ảnh sau",
        position: "{current} / {total}",
        photos: {
          first: "Phòng khách căn hộ với ánh sáng tự nhiên và ban công nhìn ra thành phố",
          second: "Không gian phòng khách sáng và ấm áp",
          third: "Căn hộ với cửa kính và ban công",
        },
      },
      search: {
        title: "Nơi chúng ta bắt đầu",
        account: "Tìm không gian nhanh hơn: <signUp>đăng ký</signUp> hoặc <logIn>đăng nhập</logIn>",
        accountSignUpClosed: "Tìm không gian nhanh hơn: <logIn>đăng nhập</logIn>",
      },
      service: {
        title: "Đồng hành cùng bạn.",
        survey: { title: "Khảo sát thực tế", description: "Thông tin rõ ràng trước khi xem nhà." },
        viewing: { title: "Hỗ trợ xem nhà", description: "Đội ngũ 43space hỗ trợ đặt lịch." },
        renting: { title: "Hỗ trợ thủ tục thuê", description: "Đồng hành cùng bạn trong quá trình thuê nhà." },
      },
      listings: { pageLabel: "Trang {page}" },
    });
  });

  it("home_texts_noSunvibe", () => {
    const texts = leaves(all.Home);
    expect(texts.length).toBeGreaterThan(0);
    for (const [key, text] of texts) expect(text, key).not.toMatch(/sunvibe/i);
  });
});
