import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { siteConfig } from "@/config/site";

import { heroStats } from "../data/content";
import { HeroSection } from "./hero-section";
import { SearchHero } from "./search-hero";

const count = (html: string, tag: string) => html.match(new RegExp(`<${tag}[\\s>]`, "g"))?.length ?? 0;

// S-11: / has one <h1>, the search hero's; the hero below it is a section of the page (W33 Task G3).
describe("the headings of /", () => {
  it("heroSection_usesH2NotH1", () => {
    const html = renderToStaticMarkup(createElement(HeroSection));

    expect(count(html, "h1")).toBe(0);
    expect(html).toMatch(/<h2[^>]*>Effortless property rentals,/);
  });

  it("searchHero_keepsTheOneH1", () => {
    expect(count(renderToStaticMarkup(createElement(SearchHero)), "h1")).toBe(1);
  });
});

const decode = (text: string) =>
  text.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const textOf = (html: string) => decode(html.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
const contentsOf = (html: string, tag: string) =>
  Array.from(html.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g")), (match) => textOf(match[1]));
const linksOf = (html: string) =>
  Array.from(html.matchAll(/<a\s[^>]*?href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g), (match) => [textOf(match[2]), decode(match[1])]);

// Pin (design-system-foundation spec 6.4, U-26): the hero keeps its texts, its h2 and its links (DSF-D12).
describe("the hero's texts and links", () => {
  it("heroSection_textsAndLinks", () => {
    const html = renderToStaticMarkup(createElement(HeroSection));

    expect(textOf(html)).toContain("AI-native property rental platform");
    expect(contentsOf(html, "h2")).toEqual(["Effortless property rentals, powered by intelligent automation."]);
    expect(textOf(html)).toContain(
      "The next-generation platform for leasing apartments, houses, and offices. We blend real estate expertise with " +
        "advanced AI to make renting seamless for everyone.",
    );
    expect(linksOf(html)).toEqual([
      ["Request Early Access", siteConfig.links.waitlist],
      ["Explore features", "#features"],
    ]);
    expect(contentsOf(html, "dt")).toEqual(heroStats.map((stat) => stat.label));
    expect(contentsOf(html, "dd")).toEqual(heroStats.flatMap((stat) => [stat.value, stat.label]));
  });

  // design-system-foundation spec 4.6 "Caller classes", 4.9: the two links keep today's size over buttonClass (UF-32).
  it("heroSection_linksKeepTodaysSize", () => {
    const html = renderToStaticMarkup(createElement(HeroSection));

    const classesOf = (text: string) => {
      const link = Array.from(html.matchAll(/<a\s[^>]*?class="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)).find(
        (match) => textOf(match[2]) === text,
      );
      return (link?.[1] ?? "").split(/\s+/);
    };
    for (const text of ["Request Early Access", "Explore features"]) {
      expect(classesOf(text)).toEqual(expect.arrayContaining(["px-7!", "py-3.5!", "text-base!", "w-full", "sm:w-auto"]));
    }
  });
});
