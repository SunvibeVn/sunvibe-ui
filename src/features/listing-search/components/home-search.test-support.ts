import { RouterContext } from "next/dist/shared/lib/router-context.shared-runtime";
import type { NextRouter } from "next/router";
import { NextIntlClientProvider } from "next-intl";
import { type ComponentProps, type FunctionComponent, type ReactElement, type ReactNode, createElement } from "react";
import { vi } from "vitest";

import messages from "@/i18n/messages/vi.json";

import { type HomeAreaGroup, homeAreaOptions } from "../lib/home-area-model";
import { DA_NANG, HAI_CHAU, HA_NOI, HOA_VANG, SON_TRA, s, t } from "../lib/search-place.test-support";
import type { PublicWard } from "../types";

import { HomeSearchProvider } from "./home-search-provider";

// The home page's parts in their tests (listing-search E07-S9 spec 6.1, 7.8): the vi messages, the provider of the five
// steps, and the router of `next/link`. Under Vitest `next/link` is the Pages Router's link, which takes its router from
// `RouterContext` and without one ends a click before `onNavigate`; the stub's watched `push` is a link's own
// navigation. The steps themselves go through `useRouter` of `next/navigation`, which each test file replaces.

/** A ward of Hà Nội, for the catalog of two provinces. */
export const BA_DINH: PublicWard = { code: "00004", name: "Ba Đình", type: "WARD" };

/** The options of "Khu vực" with one province: Đà Nẵng's three units. */
export const ONE_PROVINCE_AREAS: HomeAreaGroup[] = homeAreaOptions(
  { provinces: [DA_NANG], wardsByProvince: new Map([["48", [HAI_CHAU, SON_TRA, HOA_VANG]]]) },
  s,
  t,
);

/** The options of "Khu vực" with two provinces: one group each. */
export const TWO_PROVINCE_AREAS: HomeAreaGroup[] = homeAreaOptions(
  { provinces: [DA_NANG, HA_NOI], wardsByProvince: new Map([["48", [HAI_CHAU, SON_TRA]], ["01", [BA_DINH]]]) },
  s,
  t,
);

/** The stub router of `next/link`, with its navigation watched. */
export function linkRouterStub() {
  return {
    pathname: "/",
    asPath: "/",
    query: {},
    prefetch: vi.fn(async () => {}),
    push: vi.fn<(href: string) => Promise<boolean>>(async () => true),
    replace: vi.fn<(href: string) => Promise<boolean>>(async () => true),
  };
}

/** `createElement` takes the children as arguments, which the provider's props ask for by name. */
const Messages = NextIntlClientProvider as FunctionComponent<Partial<ComponentProps<typeof NextIntlClientProvider>>>;

/** `node` as the home page holds it: in the vi messages, the link router and the provider of the steps. */
export function inHomePage(node: ReactNode, linkRouter: ReturnType<typeof linkRouterStub> = linkRouterStub()): ReactElement {
  return createElement(
    Messages,
    { locale: "vi", messages, timeZone: "Asia/Ho_Chi_Minh" },
    createElement(RouterContext.Provider, { value: linkRouter as unknown as NextRouter }, createElement(HomeSearchProvider, null, node)),
  );
}
