import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

/** The three items of the band, in order, with the prototype's icons (shield, headset, home). */
const ITEMS: { key: "survey" | "viewing" | "renting"; icon: ReactNode }[] = [
  {
    key: "survey",
    icon: (
      <>
        <path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z" />
        <path d="m8 12 3 3 5-6" />
      </>
    ),
  },
  {
    key: "viewing",
    icon: (
      <>
        <path d="M4 13V10a8 8 0 0 1 16 0v3m-1 4c0 3-4 4-7 4" />
        <rect x="3" y="11" width="4" height="6" rx="1" />
        <rect x="17" y="11" width="4" height="6" rx="1" />
      </>
    ),
  },
  { key: "renting", icon: <path d="m3 11 9-8 9 8M5 10v11h14V10M10 21v-7h4v7" /> },
];

/**
 * The service band "Đồng hành cùng bạn." (marketing-landing home V9-19 spec 2.3, OP-8): one column on phones, three
 * from 760 px, the title beside the items from 1051 px; line rules above and below; decorative accent icons.
 */
export async function ServiceSection() {
  const t = await getTranslations("Home");

  return (
    <section
      id="home-service"
      aria-labelledby="home-service-title"
      className="mx-auto mt-5 w-full max-w-site px-(--layout-gutter) tablet:mt-6"
    >
      <div className="grid grid-cols-1 items-center gap-[9px] border-y border-line py-3 tablet:gap-y-2.5 tablet:py-3.5 min-[1051px]:grid-cols-[minmax(170px,0.85fr)_minmax(0,3fr)] min-[1051px]:gap-[18px]">
        <h2
          id="home-service-title"
          className="font-serif text-xl leading-[1.3] font-normal tracking-[-0.02em] text-ink tablet:text-[1.375rem]"
        >
          {t("service.title")}
        </h2>
        <ul className="grid grid-cols-1 gap-[9px] tablet:grid-cols-3 tablet:gap-[18px]">
          {ITEMS.map((item) => (
            <li key={item.key} className="flex min-w-0 items-center gap-[9px]">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className="size-[21px] shrink-0 text-accent tablet:size-6"
              >
                {item.icon}
              </svg>
              <div className="min-w-0">
                <strong className="block text-meta leading-[1.4] font-semibold text-ink">{t(`service.${item.key}.title`)}</strong>
                <small className="block text-footer leading-[1.4] text-ink-muted">{t(`service.${item.key}.description`)}</small>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
