import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SECTION_ICONS, SectionIcon } from "@/components/settings/SectionIcon";
import { PreferenceSwitches } from "@/components/settings/PreferenceSwitches";

describe("settings icons", () => {
  it("has an icon for every part of the Settings page", () => {
    for (const name of [
      "account",
      "alerts",
      "privacy",
      "plan",
      "data",
      "jobAlerts",
      "suggestedJobs",
    ]) {
      expect(Object.keys(SECTION_ICONS)).toContain(name);
    }
  });

  it("draws an icon that screen readers skip", () => {
    const html = renderToStaticMarkup(<SectionIcon name="privacy" />);
    expect(html).toContain("<svg");
    expect(html).toContain('aria-hidden="true"');
  });

  it("puts an icon beside each switch, and keeps the switch named by its words only", () => {
    const html = renderToStaticMarkup(
      <PreferenceSwitches jobAlertsOn suggestedJobsOn={false} />,
    );
    expect((html.match(/<svg/g) ?? []).length).toBeGreaterThanOrEqual(3); // heading + two rows
    expect(html).toContain('aria-labelledby="sw-alerts-label"');
    expect(html).toContain("Job alerts");
    expect(html).toContain("Suggested jobs");
  });
});
