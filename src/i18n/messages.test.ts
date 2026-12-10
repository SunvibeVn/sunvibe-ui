import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import type { components } from "@/api/generated/schema";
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
    expect(m.serviceArea).toBe("Hiện Sunvibe nhận ký gửi tại TP. Đà Nẵng");
  });

  it("has the BR-12 confirmation text", () => {
    expect(m.success.confirmation).toBe(
      "Sunvibe đã nhận thông tin và sẽ liên hệ lại. Thông tin của bạn chưa được đăng công khai.",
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
    const text = "Đăng ký thông tin bất động sản cần cho thuê; Sunvibe sẽ liên hệ tư vấn và hỗ trợ Quý khách.";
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

/** Every dotted key path of a message tree (leaves only). */
function keyPaths(node: unknown): string[] {
  return leaves(node).map(([path]) => path).sort();
}

const VIETNAMESE_LETTER = /[ăâđêôơưàáạảãằắặẳẵầấậẩẫèéẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/i;
const WORKSPACE_NAMESPACES = ["Workspace", "OwnerLeads", "SaleTerritories", "Surveys", "InventoryIntake", "BrokerageAgreement", "ListingPublish"];

describe("TestEnvironment, the banner of every host but www (W35a Task U1)", () => {
  it("vi.json has the D-10 text verbatim", () => {
    expect(vi.TestEnvironment.notice).toBe(
      "Môi trường thử nghiệm của Sunvibe. Chỉ dùng dữ liệu giả; dữ liệu có thể bị xóa bất cứ lúc nào.",
    );
  });

  it("en.json has its plain English equivalent for the English screens (G2 D-48)", () => {
    expect(en.TestEnvironment.notice).toBe(
      "Sunvibe test environment. Use fake data only; data may be deleted at any time.",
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
    expect(Object.keys(en).sort()).toEqual([...WORKSPACE_NAMESPACES, "Session", "TestEnvironment", "NotFound", "SiteError"].sort());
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
      message: "Đường dẫn có thể không đúng, hoặc trang không còn trên Sunvibe.",
      home: "Về trang chủ",
    });
    expect(en.NotFound).toEqual({
      title: "Page not found",
      message: "The link may be wrong, or the page is no longer on Sunvibe.",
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
    expect(m.header.home).toBe("43Space home");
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
    const claims = leaves(m).filter(([, text]) => /đã kiểm chứng|chính chủ|còn trống|đã xác minh/i.test(text));
    expect(claims).toEqual([]);
  });

  it("listingDetailTexts_vietnameseOnly", () => {
    expect(en).not.toHaveProperty("ListingDetail");
  });
});

type ReportCategory = components["schemas"]["ListingReportRequest"]["category"];

/** BR-11's six report categories in its order; `satisfies` ties each to the contract's enum (E07S2-D18). */
const REPORT_CATEGORIES = [
  "WRONG_INFORMATION",
  "ALREADY_RENTED",
  "SUSPECTED_SCAM",
  "MONEY_REQUESTED",
  "PRIVACY_EXPOSURE",
  "OTHER",
] as const satisfies readonly ReportCategory[];

/** Compiles only while the list above holds every category of the contract. */
const EVERY_REPORT_CATEGORY: [Exclude<ReportCategory, (typeof REPORT_CATEGORIES)[number]>] extends [never] ? true : false = true;

describe("vi.json ListingDetail.report (listing-detail E07-S2)", () => {
  it("listingReportTexts_br11Verbatim", () => {
    // BR-11 verbatim: the categories, the consent sentence and the three notice sentences; E-8 verbatim: rateLimited;
    // US-8 AC-1: open. Every other text is an ASSUMPTION of spec A-1 (key names E07S2-P7).
    expect(vi.ListingDetail.report).toEqual({
      open: "Báo cáo tin này",
      title: "Báo cáo tin này",
      close: "Đóng",
      categoryLegend: "Lý do báo cáo",
      categories: {
        WRONG_INFORMATION: "Thông tin sai",
        ALREADY_RENTED: "Căn đã cho thuê",
        SUSPECTED_SCAM: "Nghi lừa đảo",
        MONEY_REQUESTED: "Có người đòi tiền",
        PRIVACY_EXPOSURE: "Lộ thông tin riêng tư (ảnh hoặc nội dung)",
        OTHER: "Lý do khác",
      },
      descriptionLabel: "Mô tả (không bắt buộc)",
      descriptionHint: "Không ghi mật khẩu, mã OTP hay số thẻ.",
      contactLabel: "Số điện thoại hoặc email (không bắt buộc)",
      contactHint: "Để trống nếu bạn không muốn được liên hệ.",
      consent:
        "Tôi đồng ý để Sunvibe lưu số điện thoại hoặc email tôi để lại và chỉ dùng để liên hệ với tôi về báo cáo này.",
      submit: "Gửi báo cáo",
      notice: {
        received:
          "Sunvibe đã nhận báo cáo của bạn và sẽ xem xét. Nếu bạn để lại liên hệ, nhân viên Sunvibe có thể liên hệ để hỏi thêm.",
        noTransfer: "Đừng chuyển tiền cho bất kỳ ai trước khi xem căn tận nơi và ký hợp đồng thuê.",
        channel: "Cần gấp, gọi Sunvibe: {channel}.",
        close: "Đóng",
      },
      errors: {
        category: "Chọn một lý do báo cáo.",
        descriptionShort: "Với “Lý do khác”, mô tả cần ít nhất 20 ký tự.",
        descriptionLong: "Mô tả tối đa 1.000 ký tự.",
        descriptionInvalid: "Mô tả có ký tự không hợp lệ.",
        contact: "Nhập số điện thoại Việt Nam hoặc email hợp lệ.",
        consent: "Cần đồng ý để Sunvibe lưu liên hệ, hoặc để trống ô liên hệ.",
        rateLimited: "Bạn đã gửi nhiều báo cáo trong thời gian ngắn. Vui lòng thử lại sau.",
        generic: "Chưa gửi được báo cáo. Vui lòng thử lại.",
      },
    });
    expect(EVERY_REPORT_CATEGORY).toBe(true);
    expect(Object.keys(vi.ListingDetail.report.categories)).toEqual([...REPORT_CATEGORIES]);
  });
});

describe("vi.json ListingSearch, the home page list (listing-search E07-S13 spec section 5, E07S13-D17)", () => {
  const all: Record<string, unknown> = vi;
  const m = all.ListingSearch;

  it("listingSearch_texts_exactWords", () => {
    expect(m).toEqual({
      home: {
        title: "Tin cho thuê dài hạn",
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
        pages: "Các trang tin cho thuê",
        pageSummary: "Trang {page}/{total}",
      },
      card: {
        noPhoto: "Chưa có ảnh",
        confirmed: "Người cho thuê xác nhận còn trống ngày {date}",
      },
    });
  });

  it("listingSearch_texts_noForbiddenWords", () => {
    const texts = leaves(m);
    expect(texts).toHaveLength(17);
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
