"use client";

import { useEffect, useState } from "react";
import { AppearanceSection, DataSection, FoodCategoriesSection, MealCategoriesSection, ProfileSection, ScheduleSection, Section, TargetsSection } from "@/components/settings/sections";
import { PageHeader } from "@/components/ui/misc";
import { cn } from "@/lib/cn";

const NAV = [
  { id: "profile", label: "Profile" },
  { id: "targets", label: "Targets" },
  { id: "schedule", label: "Training days" },
  { id: "meals", label: "Meals" },
  { id: "categories", label: "Food categories" },
  { id: "appearance", label: "Appearance" },
  { id: "data", label: "Your data" },
];

export default function SettingsPage() {
  const [active, setActive] = useState("profile");
  useEffect(() => {
    const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && setActive(e.target.id)), { rootMargin: "-20% 0px -70% 0px" });
    NAV.forEach((n) => {
      const el = document.getElementById(n.id);
      if (el) io.observe(el);
    });
    return () => io.disconnect();
  }, []);
  return (
    <div className="mx-auto max-w-[1040px] px-4 pb-16 pt-6 sm:px-6 lg:px-10 lg:pt-10">
      <PageHeader title="Settings" />
      <div className="grid gap-10 md:grid-cols-[180px_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className="hidden md:block">
          <ul className="sticky top-8 flex flex-col gap-0.5">
            {NAV.map((n) => (
              <li key={n.id}>
                <a href={`#${n.id}`} className={cn("block rounded-ctl px-3 py-1.5 text-sm transition-colors", active === n.id ? "bg-surface font-semibold text-ink shadow-raise ring-1 ring-line" : "text-muted hover:text-ink")}>
                  {n.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex min-w-0 max-w-[680px] flex-col gap-10">
          <Section id="profile" title="Profile" description="Used to estimate your energy needs. Weight updates automatically from your latest weigh-in.">
            <ProfileSection />
          </Section>
          <Section id="targets" title="Daily targets" description="Changes apply from the date you choose; earlier days keep their own targets.">
            <TargetsSection />
          </Section>
          <Section id="schedule" title="Training days" description="Decides which days use gym targets and gym-day plans. Saved as you tap.">
            <ScheduleSection />
          </Section>
          <Section id="meals" title="Meals" description="The meal slots used in plans and when logging.">
            <MealCategoriesSection />
          </Section>
          <Section id="categories" title="Food categories" description="Built-in categories plus any you add for your own foods.">
            <FoodCategoriesSection />
          </Section>
          <Section id="appearance" title="Appearance" description="Saved to your account, so every device looks the same.">
            <AppearanceSection />
          </Section>
          <Section id="data" title="Your data" description="Everything stays on this server. Take a copy whenever you like.">
            <DataSection />
          </Section>
        </div>
      </div>
    </div>
  );
}
