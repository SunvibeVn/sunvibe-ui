"use client";

import Link from "next/link";
import { useRef, type ReactNode } from "react";

import { Logo } from "@/components/brand/logo";
import { siteConfig } from "@/config/site";

import { useHeaderVisibility } from "./use-header-visibility";

// Keep usable target sizes and ink outlines for the logo and every caller-provided action.
const DESCENDANTS = [
  "[&_a:focus-visible]:outline-2 [&_a:focus-visible]:outline-offset-2 [&_a:focus-visible]:outline-focus",
  "[&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-2 [&_button:focus-visible]:outline-focus",
  "max-sm:[&_a]:min-h-11 max-sm:[&_a]:min-w-11 max-sm:[&_button]:min-h-11 max-sm:[&_button]:min-w-11",
  "sm:[&_a]:min-h-6 sm:[&_a]:min-w-6 sm:[&_button]:min-h-6 sm:[&_button]:min-w-6",
].join(" ");

/** `actions` contains extra header items supplied by features, including the user menu. */
export function SiteHeader({ actions }: { actions?: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const hidden = useHeaderVisibility(ref);

  return (
    <header
      ref={ref}
      data-site-header
      data-header-hidden={hidden}
      className={`sticky top-0 z-50 h-(--site-header-height) border-b border-line bg-page transition-transform duration-[220ms] focus-within:transition-none motion-reduce:transition-none ${hidden ? "site-header-hidden" : ""} ${DESCENDANTS}`}
    >
      <nav className="grid h-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center px-3 tablet:px-6 compact:px-10">
        <Link href="/" aria-label={`${siteConfig.name} home`} className="col-start-2 inline-flex min-h-11 items-center rounded-base">
          <Logo tone="image" imageSizeClassName="h-auto w-[116px] tablet:w-[150px] [@media(max-width:350px)]:w-[108px]" />
        </Link>
        <div className="col-start-3 flex min-w-0 max-w-full items-center justify-self-end gap-0 tablet:gap-2.5 compact:gap-6">
          {actions}
        </div>
      </nav>
    </header>
  );
}
