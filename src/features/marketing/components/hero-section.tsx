import { getTranslations } from "next-intl/server";

import { HeroPhotoPanel } from "./hero-photo-panel";

/** The three hero photos (OP-6), copies of the prototype's photos, with their alt-text keys. */
const PHOTOS = [
  { src: "/images/home/hero-1.jpg", alt: "first" },
  { src: "/images/home/hero-2.jpg", alt: "second" },
  { src: "/images/home/hero-3.jpg", alt: "third" },
] as const;

const twoDigits = (value: number) => String(value).padStart(2, "0");

/**
 * The V9-19 hero (marketing-landing home V9-19 spec 2.1): the photo carousel, the eyebrow and the page's one h1. Phones:
 * the photo on top, then the text with the photo buttons in its row; from 760 px a `1.35fr 1fr` grid within 1440 px,
 * the photo left, the text right, the buttons over the photo.
 */
export async function HeroSection() {
  const t = await getTranslations("Home");
  const total = twoDigits(PHOTOS.length);

  return (
    <section
      aria-label={t("hero.label")}
      className="grid grid-cols-1 tablet:mx-auto tablet:w-full tablet:max-w-hero tablet:grid-cols-[1.35fr_1fr] tablet:border-b tablet:border-line"
    >
      <HeroPhotoPanel
        photos={PHOTOS.map((photo) => ({ src: photo.src, alt: t(`hero.photos.${photo.alt}`) }))}
        positions={PHOTOS.map((_, index) => t("hero.position", { current: twoDigits(index + 1), total }))}
        previousLabel={t("hero.previous")}
        nextLabel={t("hero.next")}
      />
      <div className="col-start-1 row-start-2 min-w-0 px-(--layout-gutter) pt-1 tablet:col-start-2 tablet:row-start-1 tablet:flex tablet:flex-col tablet:justify-center tablet:px-12 tablet:py-11 tablet:max-compact:p-8">
        <div className="flex min-h-11 items-center tablet:min-h-0">
          <p className="flex items-center gap-2 text-small font-normal text-ink">
            <span aria-hidden className="block h-px w-5 bg-current" />
            <span className="tracking-[0.18em]">{t("hero.eyebrow")}</span>
          </p>
        </div>
        <h1 className="mt-[3px] font-serif text-hero font-normal tracking-[-0.025em] text-ink tablet:mt-4 tablet:text-hero-wide">
          <span className="block text-balance">{t("hero.titleStart")}</span>{" "}
          <span className="block text-balance">{t("hero.titleEnd")}</span>
        </h1>
      </div>
    </section>
  );
}
