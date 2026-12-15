"use client";

import { BREAK_REASONS, isCareerBreak, newBreak } from "@/lib/career-break";
import { NavMenu } from "@/components/NavMenu";
import { SERVICES, type ServiceItem } from "@/lib/services";
import { MarketPicker } from "@/components/builder/MarketPicker";
import { FresherPanel } from "@/components/builder/FresherPanel";
import { FixesPanel } from "@/components/builder/FixesPanel";
import { TailorPanel } from "@/components/builder/TailorPanel";
import { Ordered, Sec } from "@/components/templates/Ordered";
import { Rich } from "@/components/templates/Rich";
import { applyLayout, layoutScale, photoShape } from "@/lib/layout";
import { RichTextarea } from "@/components/builder/RichTextarea";
import { DesignPanel } from "@/components/builder/DesignPanel";
import { AtsPanel } from "@/components/builder/AtsPanel";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { customItemDates, customSections, extraSections, type CustomSection, type CustomSectionItem, type ResumeCustomization, type ResumeData, type ExperienceEntry, type EducationEntry, type ProjectEntry, type CertificationEntry, type EarlierRole, type SkillGroup } from "@/lib/types";
import { scoreResumeQuality, resumeScoreLevel } from "@/lib/resume-score";
import type { Plan, UsagePeriod } from "@/lib/limits";
import type { Allowance, PlanAllowances } from "@/lib/free-usage";
import { BuilderTabs, MobileViewToggle, LettrNotes, ScoreStamp, goToSection } from "@/components/builder/BuilderChrome";
import { ScoreRing } from "@/components/ScoreRing";
import { SkillsPreview } from "@/components/templates/Skills";
import { resolveAccent, getFontPair, darkenHex, softenHex, readableAccent, accentCompanyOn } from "@/lib/customization";
import { RibbonPreview, SplitPreview, ScholarPreview, FresherPreview, GridPreview, SpotlightPreview, HighlightsPreview, RailPreview, PortraitPreview, HairlinePreview } from "@/components/templates/NewPreviews";

import { TEMPLATE_IDS, isTemplateFree } from "@/lib/templates";
import { FREE_AI_REWRITES } from "@/lib/free-plan";
import { findBlanks } from "@/lib/blanks";
import { trackResumeDownload } from "@/lib/analytics";
import { ProBadge } from "@/components/ProBadge";
import {
  MONTHS,
  EXPECTED_YEARS_AHEAD,
  currentMonthNumber,
  datePairProblem,
  endsBeforeStart,
  monthNumber,
  toMonthNumber,
} from "@/lib/resume-dates";
import { addSkill, contactParts } from "@/lib/contact";
import { bulletsGuide, skillsGuide, summaryGuide } from "@/lib/guidance";
import { GuideCount } from "@/components/builder/GuideCount";
import { PersonalDetails } from "@/components/builder/PersonalDetails";
import { LanguageLevels } from "@/components/builder/LanguageLevels";
import { PrivacyNote } from "@/components/PrivacyNote";
import { LetterDesigns } from "@/components/builder/LetterDesigns";
import { EarlierRoles } from "@/components/templates/EarlierRoles";
import { projectBullets, withSkillGroups, MAX_GROUP_LENGTH, filledSkillGroups } from "@/lib/resume-sections";
import { GroupHeading } from "@/components/templates/GroupHeading";

const TEMPLATES: readonly string[] = TEMPLATE_IDS;

type EditorTab = "edit" | "score" | "match" | "tailor" | "agent" | "cover-letter" | "resignation-letter";

/** How long after the last change the builder saves on its own. */
const AUTOSAVE_DELAY_MS = 1500;

export function ResumeEditor({
  resumeId,
  initialTitle,
  initialTemplate,
  initialData,
  plan,
  googleDriveConnected,
  templateOverride,
  allowances,
  initialTab = "edit",
}: {
  resumeId: string;
  initialTitle: string;
  initialTemplate: string;
  initialData: ResumeData;
  plan: Plan;
  googleDriveConnected: boolean;
  /** A template picked elsewhere ("Use this template") to switch to; saved like any other change. */
  templateOverride?: string;
  /** Free-plan counters ("1 of 1 used"). Not needed on Premium. */
  allowances?: PlanAllowances;
  initialTab?: EditorTab;
}) {
  const router = useRouter();
  const [title, setTitle] = useState(initialTitle);
  const [template, setTemplate] = useState(templateOverride ?? initialTemplate);
  const [data, setData] = useState<ResumeData>(initialData);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [tab, setTab] = useState<EditorTab>(initialTab);
  // Tabs stay mounted once opened, so a cover letter, the agent chat or a
  // pasted job post aren't thrown away when you switch tabs and come back.
  const [openedTabs, setOpenedTabs] = useState<EditorTab[]>([initialTab]);
  // One job post for the whole builder: paste it once, use it for the ATS
  // score and the cover letter.
  const [jobPost, setJobPost] = useState("");
  const [jobCompany, setJobCompany] = useState("");
  const [pdfUpgradeRequired, setPdfUpgradeRequired] = useState<string | null>(null);
  /** Shown after a free-plan PDF that carries the "Made with Lettr" line. */
  const [pdfFooterNote, setPdfFooterNote] = useState(false);
  const [docxUpgradeRequired, setDocxUpgradeRequired] = useState<string | null>(null);
  const [driveStatus, setDriveStatus] = useState<"idle" | "loading" | "upgrade" | "connect">("idle");
  const [driveLink, setDriveLink] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<"form" | "preview">("form");
  const [sharing, setSharing] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [readyFile, setReadyFile] = useState<File | null>(null);
  /** A download that's waiting because the resume still has [X]-style blanks. */
  const [blankWarning, setBlankWarning] = useState<{ action: "pdf" | "docx" | "share"; count: number } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  function showTab(next: EditorTab) {
    setTab(next);
    setOpenedTabs((list) => (list.includes(next) ? list : [...list, next]));
  }

  /** The Services menu: tabs switch in place; other services save first, then open. */
  function pickService(item: ServiceItem): boolean {
    if (item.label === "Resume builder") { showTab("edit"); return true; }
    if (item.tab) { showTab(item.tab); return true; }
    // A pasted job post is only kept on this page, so ask before leaving with one.
    if (jobPost.trim() && !window.confirm("Leaving this page clears the job post you pasted. Leave anyway?")) return true;
    if (latest.current.snapshot === savedRef.current) return false;
    void save("auto").then((ok) => { if (ok) router.push(item.appHref ?? item.href); });
    return true;
  }

  // A job post handed over from the Applications tracker (or the homepage
  // demo before sign-up). Read once, then cleared so it doesn't follow you
  // to every other resume.
  useEffect(() => {
    try {
      const pendingJd = window.localStorage.getItem("lettr_pending_jd");
      const pendingCompany = window.localStorage.getItem("lettr_pending_company");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only storage, must run after mount
      if (pendingJd) setJobPost(pendingJd);
      if (pendingCompany) setJobCompany(pendingCompany);
      window.localStorage.removeItem("lettr_pending_jd");
      window.localStorage.removeItem("lettr_pending_company");
    } catch {
      // storage unavailable
    }
  }, []);

  // ---------- Saving ----------
  // Every change is saved automatically a moment after you stop typing, so
  // nothing is lost if you leave the page. The Save button still works for
  // anyone who likes to press it.
  const snapshot = useMemo(() => JSON.stringify({ title, template, data }), [title, template, data]);
  // What the server has. Starts as the loaded resume, so a template switch
  // passed in through the link counts as a change and gets saved.
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    JSON.stringify({ title: initialTitle, template: initialTemplate, data: initialData })
  );
  const dirty = snapshot !== savedSnapshot;
  const latest = useRef({ title, template, data, snapshot });
  const savedRef = useRef(savedSnapshot);
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const deletedRef = useRef(false);
  /** Free plan with a Premium template picked: it previews, but only Premium can save it. */
  const proTemplatePreview = plan === "free" && !isTemplateFree(template);

  useEffect(() => {
    latest.current = { title, template, data, snapshot };
  }, [title, template, data, snapshot]);

  const save = useCallback(
    (mode: "auto" | "manual" = "manual"): Promise<boolean> => {
      const run = async (): Promise<boolean> => {
        const cur = latest.current;
        if (deletedRef.current) return true;
        if (mode === "auto" && cur.snapshot === savedRef.current) return true;
        // On the free plan a Premium template can be previewed but not saved, so
        // automatic saves keep the content and leave the saved template alone.
        const keepTemplate = mode === "auto" && plan === "free" && !isTemplateFree(cur.template);
        setSaveStatus("saving");
        setSaveError(null);
        try {
          const res = await fetch(`/api/resumes/${resumeId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(keepTemplate ? { title: cur.title, data: cur.data } : { title: cur.title, template: cur.template, data: cur.data }),
          });
          if (!res.ok) {
            const body = await res.json().catch(() => ({}));
            setSaveStatus("error");
            setSaveError(body.error ?? "Couldn't save your changes. Try again.");
            return false;
          }
          savedRef.current = cur.snapshot;
          setSavedSnapshot(cur.snapshot);
          setSaveStatus("saved");
          return true;
        } catch {
          setSaveStatus("error");
          setSaveError("Couldn't save. Check your internet connection. Your changes are still here, so try again.");
          return false;
        }
      };
      // One save at a time, in order, so an older save can never land last.
      const next = saveQueue.current.then(run, run);
      saveQueue.current = next;
      return next;
    },
    [plan, resumeId]
  );

  // Save a moment after the last change.
  useEffect(() => {
    if (!dirty) return;
    const t = window.setTimeout(() => void save("auto"), AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [snapshot, dirty, save]);

  // Leaving with changes that haven't reached the server yet: save them on
  // the way out (in-app links), and ask before closing the tab.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden" && latest.current.snapshot !== savedRef.current) void save("auto");
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      if (latest.current.snapshot !== savedRef.current) void save("auto");
    };
  }, [save]);

  useEffect(() => {
    if (!dirty && saveStatus !== "saving") return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, saveStatus]);

  // The "More" menu closes when you tap anywhere else or press Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const [downloading, setDownloading] = useState(false);
  const fileBase = (data.contact.fullName || "resume").trim().replace(/\s+/g, "_");

  /** Builds the PDF on the server (counts as a download on the free plan). Returns null if blocked or failed. */
  async function fetchPdf(): Promise<{ blob: Blob; name: string } | null> {
    setPdfUpgradeRequired(null);
    try {
      const res = await fetch("/api/resumes/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resume: data, template }),
      });
      if (res.status === 402) {
        const body = await res.json().catch(() => ({}));
        setPdfUpgradeRequired(body.error ?? "Upgrade to Premium to export this.");
        return null;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setSaveError(body.error ?? "Couldn't create the PDF. Please try again.");
        return null;
      }
      setPdfFooterNote(res.headers.get("X-Lettr-Footer") === "1");
      trackResumeDownload("pdf");
      return { blob: await res.blob(), name: `${fileBase}.pdf` };
    } catch {
      setSaveError("Couldn't reach the server to make your PDF. Check your connection and try again.");
      return null;
    }
  }

  function saveBlob(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Some browsers (Safari, Firefox) start the download after click() returns.
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  /**
   * AI rewrites leave [X]-style blanks for real numbers. Before a file leaves
   * Lettr, point them out once, so nobody sends "[X]%" to a recruiter.
   */
  function blanksCheck(action: "pdf" | "docx" | "share"): boolean {
    const count = findBlanks(data).length;
    if (count === 0) return true;
    setMenuOpen(false);
    setBlankWarning({ action, count });
    return false;
  }

  function continueAnyway() {
    const pending = blankWarning?.action;
    setBlankWarning(null);
    if (pending === "pdf") void exportPdf(true);
    else if (pending === "docx") void exportDocx(true);
    else if (pending === "share") void shareWhatsApp(true);
  }

  async function exportPdf(skipBlankCheck = false) {
    if (downloading) return;
    if (!skipBlankCheck && !blanksCheck("pdf")) return;
    setDownloading(true);
    const pdf = await fetchPdf();
    setDownloading(false);
    if (pdf) saveBlob(pdf.blob, pdf.name);
  }

  /**
   * Share the PDF straight to WhatsApp (or any app) using the phone's share
   * sheet. Computers without file sharing get the PDF downloaded plus a
   * pointer to WhatsApp Web, since a link can't carry the file itself.
   */
  async function shareWhatsApp(skipBlankCheck = false) {
    if (!skipBlankCheck && !blanksCheck("share")) return;
    setShareNote(null);
    setSharing(true);
    const pdf = await fetchPdf();
    setSharing(false);
    setMenuOpen(false);
    if (!pdf) return;
    const file = new File([pdf.blob], pdf.name, { type: "application/pdf" });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: "My resume", text: "Here's my resume." });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return; // they closed the share sheet
        if (err instanceof DOMException && err.name === "NotAllowedError") {
          // Building the PDF took too long for the browser to still treat this as a tap.
          // Keep the file ready and ask for one more tap to open the share sheet.
          setReadyFile(file);
          return;
        }
      }
    }
    saveBlob(pdf.blob, pdf.name);
    setShareNote("Your PDF is downloaded. Open WhatsApp and attach it to your chat.");
  }

  async function exportDocx(skipBlankCheck = false) {
    if (!skipBlankCheck && !blanksCheck("docx")) return;
    setMenuOpen(false);
    setDocxUpgradeRequired(null);
    try {
      const res = await fetch("/api/resumes/docx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resume: data }),
      });
      if (res.status === 402) {
        const body = await res.json().catch(() => ({}));
        setDocxUpgradeRequired(body.error ?? "DOCX export is a Premium feature.");
        return;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setSaveError(body.error ?? "Couldn't create the Word file. Please try again.");
        return;
      }
      trackResumeDownload("docx");
      saveBlob(await res.blob(), `${fileBase}.docx`);
    } catch {
      setSaveError("Couldn't reach the server to make your Word file. Check your connection and try again.");
    }
  }

  async function exportToDrive() {
    if (!googleDriveConnected) {
      setDriveStatus("connect");
      return;
    }
    setDriveStatus("loading");
    setDriveLink(null);
    try {
      const res = await fetch("/api/resumes/drive-export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resume: data, template }),
      });
      const body = await res.json().catch(() => ({}));

      if (res.status === 402) {
        setDriveStatus("upgrade");
        return;
      }
      if (res.status === 428) {
        setDriveStatus("connect");
        return;
      }
      if (!res.ok) {
        setDriveStatus("idle");
        setSaveError(body.error ?? "Couldn't export to Google Drive.");
        return;
      }
      setDriveStatus("idle");
      setDriveLink(body.webViewLink);
    } catch {
      setDriveStatus("idle");
      setSaveError("Couldn't reach Google Drive right now. Try again.");
    }
  }

  async function deleteThisResume() {
    setMenuOpen(false);
    if (!confirm("Delete this resume? This cannot be undone.")) return;
    deletedRef.current = true;
    const res = await fetch(`/api/resumes/${resumeId}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) {
      deletedRef.current = false;
      setSaveError("Couldn't delete this resume. Try again.");
      return;
    }
    router.push("/dashboard");
  }

  const liveScore = scoreResumeQuality(data);
  const upgradeMessage = pdfUpgradeRequired || docxUpgradeRequired;

  function goFix(sectionKey: string) {
    showTab("edit");
    setMobileView("form");
    goToSection(sectionKey);
  }

  function blankSection(): string {
    const first = findBlanks(data)[0];
    return first?.section ?? "experience";
  }

  const pillOutline =
    "btn-press inline-flex items-center justify-center min-h-11 px-4 rounded-full bg-white border-2 border-ink text-ink text-sm font-bold";

  return (
    <main className="flex-1 flex flex-col bg-cream text-ink">
      <header className="border-b border-rule bg-cream px-3 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0 basis-full sm:basis-auto flex-1">
          <Link
            href="/dashboard"
            aria-label="Back to dashboard"
            title="Back to dashboard"
            onClick={(e) => {
              // Make sure the last few keystrokes are saved before leaving.
              if (latest.current.snapshot === savedRef.current) return;
              e.preventDefault();
              void save("auto").then(() => router.push("/dashboard"));
            }}
            className="w-11 h-11 shrink-0 rounded-full bg-ink text-gold font-brand font-extrabold text-xl flex items-center justify-center -rotate-6 hover:rotate-0 transition-transform"
          >
            L
          </Link>
          {plan === "pro" && <ProBadge className="hidden sm:inline-flex" />}
          <div className="min-w-0 flex-1">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              aria-label="Resume title"
              className="font-brand font-extrabold text-xl sm:text-2xl tracking-tight bg-transparent focus:outline-none border-b-2 border-transparent focus:border-brand-blue min-w-0 w-full py-1"
            />
            <p className="text-xs font-bold text-slate min-h-4 truncate" aria-live="polite">
              {saveStatus === "saving"
                ? "Saving…"
                : saveStatus === "error"
                ? "Not saved"
                : dirty
                ? "Editing…"
                : saveStatus === "saved"
                ? "✓ All changes saved"
                : ""}
              {proTemplatePreview && saveStatus !== "error" && (
                <span className="font-semibold">
                  {saveStatus === "saving" || dirty || saveStatus === "saved" ? " · " : ""}
                  Premium template: preview only
                </span>
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 ml-auto">
          <select
            value={template}
            onChange={(e) => setTemplate(e.target.value)}
            aria-label="Template"
            title="Template (also in Design)"
            className="hidden md:block min-h-11 max-w-[8rem] sm:max-w-none text-sm font-bold border-2 border-rule rounded-full px-3 bg-white focus:outline-none focus:border-brand-blue"
          >
            {TEMPLATES.map((t) => (
              <option key={t} value={t}>
                {t[0].toUpperCase() + t.slice(1)}
                {plan === "free" && !isTemplateFree(t) ? " (Premium)" : ""}
              </option>
            ))}
          </select>
          <NavMenu
            id="editor-services"
            label="Services"
            items={SERVICES}
            align="right"
            buttonClassName={`${pillOutline} gap-1.5`}
            onSelect={pickService}
          />
          <button onClick={() => void save("manual")} disabled={saveStatus === "saving"} className={`${pillOutline} disabled:opacity-60`}>
            {saveStatus === "saving" ? "Saving…" : "Save"}
          </button>
          <button
            onClick={() => void exportPdf()}
            disabled={downloading}
            aria-busy={downloading}
            className="btn-press inline-flex items-center justify-center min-h-11 px-5 rounded-full bg-brand-blue text-white text-sm font-bold shadow-[0_4px_0_var(--brand-blue-deep)] disabled:opacity-70"
          >
            {downloading ? (
              "Preparing…"
            ) : (
              <>
                <span className="sm:hidden">PDF</span>
                <span className="hidden sm:inline">Download PDF</span>
              </>
            )}
          </button>
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className={pillOutline}
            >
              More
            </button>
            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-2 z-30 bg-white border-2 border-ink rounded-2xl py-2 w-60 max-w-[calc(100vw-1.5rem)] text-[15px] shadow-[5px_5px_0_var(--ink)]"
              >
                <button
                  role="menuitem"
                  onClick={() => void shareWhatsApp()}
                  disabled={sharing}
                  className="flex items-center gap-2 w-full text-left px-4 min-h-11 font-bold hover:bg-sand disabled:opacity-60"
                >
                  <WhatsAppIcon />
                  {sharing ? "Preparing PDF…" : "Share on WhatsApp"}
                </button>
                <button role="menuitem" onClick={() => void exportDocx()} className="flex items-center gap-2 w-full text-left px-4 min-h-11 hover:bg-sand">
                  Download Word (.docx)
                  {plan === "free" && <span className="text-[10px] font-extrabold bg-ink text-gold px-1.5 py-0.5 rounded-full">Premium</span>}
                </button>
                {driveStatus === "connect" ? (
                  <a role="menuitem" href="/api/google/connect" className="flex items-center px-4 min-h-11 font-bold text-brand-blue hover:bg-sand">
                    Connect Google Drive →
                  </a>
                ) : driveLink ? (
                  <a role="menuitem" href={driveLink} target="_blank" rel="noreferrer" className="flex items-center px-4 min-h-11 font-bold text-brand-blue hover:bg-sand">
                    Open in Drive ✓
                  </a>
                ) : (
                  <button
                    role="menuitem"
                    onClick={() => void exportToDrive()}
                    disabled={driveStatus === "loading"}
                    className="flex items-center gap-2 w-full text-left px-4 min-h-11 hover:bg-sand disabled:opacity-60"
                  >
                    {driveStatus === "loading" ? "Uploading…" : "Save to Google Drive"}
                    {plan === "free" && <span className="text-[10px] font-extrabold bg-ink text-gold px-1.5 py-0.5 rounded-full">Premium</span>}
                  </button>
                )}
                <div className="border-t border-rule my-1" />
                <button role="menuitem" onClick={() => void deleteThisResume()} className="flex items-center w-full text-left px-4 min-h-11 text-red-600 hover:bg-red-50">
                  Delete resume
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {blankWarning && (
        <div role="alertdialog" aria-labelledby="blank-warning-title" className="bg-gold-soft text-ink px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <p id="blank-warning-title" className="text-sm">
            <strong>
              {blankWarning.count === 1 ? "1 line still has a blank" : `${blankWarning.count} lines still have blanks`} like [X] to fill in.
            </strong>{" "}
            Recruiters will see {blankWarning.count === 1 ? "it" : "them"} exactly as written.
          </p>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={() => {
                setBlankWarning(null);
                goFix(blankSection());
              }}
              className="btn-press inline-flex items-center min-h-10 px-4 rounded-full bg-ink text-white text-sm font-bold"
            >
              Show me
            </button>
            <button onClick={continueAnyway} className="inline-flex items-center min-h-10 px-3 text-sm font-bold underline">
              {blankWarning.action === "share" ? "Share anyway" : "Download anyway"}
            </button>
            <button
              onClick={() => setBlankWarning(null)}
              aria-label="Dismiss"
              className="w-10 h-10 rounded-full hover:bg-gold/40"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {pdfFooterNote && !(saveError || upgradeMessage) && (
        <div className="bg-gold-soft text-ink px-4 sm:px-6 py-3 flex items-center justify-between gap-3 text-sm">
          <span>
            Your PDF is ready. Free PDFs after your first have a small &ldquo;Made with Lettr&rdquo; line at the bottom.
          </span>
          <div className="flex items-center gap-3 shrink-0">
            <Link href="/pricing" className="underline font-bold">
              Remove it with Premium →
            </Link>
            <button
              onClick={() => setPdfFooterNote(false)}
              aria-label="Dismiss"
              className="w-10 h-10 rounded-full hover:bg-gold/40"
            >
              ✕
            </button>
          </div>
        </div>
      )}
      {(saveError || upgradeMessage || driveStatus === "upgrade") && (
        <div className="bg-red-50 text-red-700 px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <span>{saveError || upgradeMessage || "Google Drive export is a Premium feature."}</span>
          <div className="flex items-center gap-3 shrink-0">
            {(upgradeMessage || driveStatus === "upgrade" || saveError?.toLowerCase().includes("pro")) && (
              <Link href="/pricing" className="underline font-bold">Upgrade →</Link>
            )}
            <button
              onClick={() => {
                setSaveError(null);
                setPdfUpgradeRequired(null);
                setDocxUpgradeRequired(null);
                if (driveStatus === "upgrade") setDriveStatus("idle");
              }}
              aria-label="Dismiss"
              className="w-10 h-10 rounded-full hover:bg-red-100 text-red-700"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {readyFile && (
        <div className="bg-[#E7F8EE] text-[#145C32] px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <span className="font-bold">Your PDF is ready to share.</span>
          <button
            onClick={async () => {
              const f = readyFile;
              setReadyFile(null);
              try {
                await navigator.share({ files: [f], title: "My resume", text: "Here's my resume." });
              } catch {
                // closed or not allowed - nothing else to do
              }
            }}
            className="inline-flex items-center gap-2 min-h-10 px-4 rounded-full bg-[#1F9D55] text-white text-sm font-bold shrink-0"
          >
            Share now
          </button>
        </div>
      )}

      {shareNote && (
        <div className="bg-[#E7F8EE] text-[#145C32] px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <span className="font-bold">{shareNote}</span>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href="https://web.whatsapp.com/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center min-h-10 px-4 rounded-full bg-[#1F9D55] text-white text-sm font-bold"
            >
              Open WhatsApp
            </a>
            <button onClick={() => setShareNote(null)} aria-label="Dismiss" className="w-10 h-10 rounded-full hover:bg-[#cdeedb]">
              ✕
            </button>
          </div>
        </div>
      )}

      <BuilderTabs
        tabs={[
          { id: "edit", label: "Edit" },
          { id: "agent", label: "AI Agent", pro: true },
          { id: "score", label: "Score" },
          { id: "match", label: "ATS score" },
          { id: "tailor", label: "Tailor" },
          { id: "cover-letter", label: "Cover letter" },
          { id: "resignation-letter", label: "Resignation letter", pro: true },
        ]}
        active={tab}
        onChange={(id) => showTab(id as EditorTab)}
        showPro={plan === "free"}
      />

      <MobileViewToggle view={mobileView} setView={setMobileView} />

      <div className="flex-1 grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] min-h-0">
        <h1 className="sr-only">Resume builder</h1>
        <div className={`overflow-y-auto px-4 sm:px-8 py-6 sm:py-8 ${mobileView === "preview" ? "hidden lg:block" : ""}`}>
          {openedTabs.includes("edit") && (
            <div hidden={tab !== "edit"}>
              <EditForm data={data} setData={setData} plan={plan} rewrites={allowances?.rewrites} fresher={allowances?.fresherBullets} period={allowances?.period} template={template} setTemplate={setTemplate} />
            </div>
          )}
          {openedTabs.includes("agent") && (
            <div hidden={tab !== "agent"}>
              <UpgradeGate locked={plan === "free"} feature="The AI Resume Agent">
                <AgentPanel data={data} setData={setData} />
              </UpgradeGate>
            </div>
          )}
          {/* Stays mounted once opened, so unused AI rewrite options and Undo survive a trip to another tab. */}
          {openedTabs.includes("score") && (
            <div hidden={tab !== "score"}>
              <ScorePanel data={data} plan={plan} setData={setData} aiFixes={allowances?.aiFixes} period={allowances?.period} />
            </div>
          )}
          {openedTabs.includes("match") && (
            <div hidden={tab !== "match"}>
              <AtsPanel
                data={data}
                template={template}
                onFix={goFix}
                jobPost={jobPost}
                onJobPostChange={setJobPost}
                onAddSkill={(k) => setData((d) => ({ ...d, skills: addSkill(d.skills, k) }))}
                keywordsShown={allowances?.keywordsShown}
                analyst={allowances ? { ...allowances.atsAnalyst, period: allowances.period } : undefined}
              />
            </div>
          )}
          {openedTabs.includes("tailor") && (
            <div hidden={tab !== "tailor"}>
              <TailorPanel
                data={data}
                resumeId={resumeId}
                jobPost={jobPost}
                setJobPost={setJobPost}
                isPro={plan === "pro"}
                allowance={allowances?.tailor}
                period={allowances?.period}
              />
            </div>
          )}
          {openedTabs.includes("cover-letter") && (
            <div hidden={tab !== "cover-letter"}>
              <CoverLetterPanel
                data={data}
                plan={plan}
                allowance={allowances?.coverLetters}
                period={allowances?.period}
                jd={jobPost}
                setJd={setJobPost}
                company={jobCompany}
                setCompany={setJobCompany}
              />
            </div>
          )}
          {openedTabs.includes("resignation-letter") && (
            <div hidden={tab !== "resignation-letter"}>
              <UpgradeGate locked={plan === "free"} feature="The resignation letter builder">
                <ResignationLetterPanel data={data} plan={plan} />
              </UpgradeGate>
            </div>
          )}
        </div>
        <div
          className={`bg-sand border-l border-rule px-4 sm:px-8 py-6 sm:py-8 lg:sticky lg:top-0 lg:self-start lg:h-screen lg:overflow-y-auto ${
            mobileView === "form" ? "hidden lg:block" : ""
          }`}
        >
          <div className="max-w-2xl mx-auto flex flex-col gap-6">
            <LettrNotes data={data} fullAccess={plan === "pro"} onGo={goFix} />
            <div className="relative">
              <div className="absolute -top-4 -right-2 sm:-right-4 z-10">
                <ScoreStamp score={liveScore.overall} />
              </div>
              <ResumePreview data={data} template={template} />
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

export { MobileViewToggle };

function WhatsAppIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="#1F9D55">
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.6.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .2-1.2c-.1-.1-.3-.2-.5-.3Z" />
    </svg>
  );
}

// ---------- Upgrade gate ----------

function UpgradeGate({
  locked,
  feature,
  children,
}: {
  locked: boolean;
  feature: string;
  children: React.ReactNode;
}) {
  if (!locked) return <>{children}</>;
  return (
    <div className="max-w-xl bg-white border-2 border-ink rounded-[28px] shadow-[6px_6px_0_var(--ink)] p-8 text-center">
      <span className="inline-block bg-ink text-gold text-xs font-extrabold px-3 py-1 rounded-full mb-3">Premium feature</span>
      <p className="text-lg text-slate mb-6">{feature} is available on the Premium plan.</p>
      <Link
        href="/pricing"
        className="btn-press inline-flex items-center min-h-12 px-6 rounded-full bg-gold text-ink font-extrabold shadow-[0_4px_0_var(--gold-deep)]"
      >
        See Premium
      </Link>
    </div>
  );
}

// ---------- Edit form ----------

export function EditForm({
  data,
  setData,
  plan,
  rewrites,
  fresher,
  period,
  guest = false,
  template,
  setTemplate,
}: {
  data: ResumeData;
  setData: React.Dispatch<React.SetStateAction<ResumeData>>;
  plan?: Plan;
  rewrites?: Allowance;
  /** Fresher bullet drafts left. Only passed on the free plan; Premium is unlimited. */
  fresher?: Allowance;
  period?: UsagePeriod;
  /** For the template picker in the Design panel. */
  template?: string;
  setTemplate?: (t: string) => void;
  /** Not signed in - AI buttons explain how to unlock them instead of calling the API. */
  guest?: boolean;
}) {
  function updateContact<K extends keyof ResumeData["contact"]>(key: K, value: string) {
    setData((d) => ({ ...d, contact: { ...d.contact, [key]: value } }));
  }

  function addExperience() {
    const entry: ExperienceEntry = {
      id: crypto.randomUUID(),
      company: "",
      role: "",
      startDate: "",
      endDate: "Present",
      bullets: [""],
    };
    setData((d) => ({ ...d, experience: [...d.experience, entry] }));
  }

  const [breakMenu, setBreakMenu] = useState(false);
  function addBreak(reason: string) {
    setData((d) => ({ ...d, experience: [...d.experience, newBreak(reason, crypto.randomUUID())] }));
    setBreakMenu(false);
  }

  function updateExperience(id: string, patch: Partial<ExperienceEntry>) {
    setData((d) => ({
      ...d,
      experience: d.experience.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    }));
  }

  function removeExperience(id: string) {
    setData((d) => ({ ...d, experience: d.experience.filter((e) => e.id !== id) }));
  }

  function addEducation() {
    const entry: EducationEntry = {
      id: crypto.randomUUID(),
      school: "",
      degree: "",
      startDate: "",
      endDate: "",
    };
    setData((d) => ({ ...d, education: [...d.education, entry] }));
  }

  function updateEducation(id: string, patch: Partial<EducationEntry>) {
    setData((d) => ({
      ...d,
      education: d.education.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    }));
  }

  function removeEducation(id: string) {
    setData((d) => ({ ...d, education: d.education.filter((e) => e.id !== id) }));
  }

  function addProject() {
    const entry: ProjectEntry = { id: crypto.randomUUID(), name: "", link: "", description: "" };
    setData((d) => ({ ...d, projects: [...(d.projects ?? []), entry] }));
  }

  function updateProject(id: string, patch: Partial<ProjectEntry>) {
    setData((d) => ({ ...d, projects: (d.projects ?? []).map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
  }

  function removeProject(id: string) {
    setData((d) => ({ ...d, projects: (d.projects ?? []).filter((p) => p.id !== id) }));
  }

  function addCertification() {
    const entry: CertificationEntry = { id: crypto.randomUUID(), name: "", issuer: "", date: "" };
    setData((d) => ({ ...d, certifications: [...(d.certifications ?? []), entry] }));
  }

  function updateCertification(id: string, patch: Partial<CertificationEntry>) {
    setData((d) => ({
      ...d,
      certifications: (d.certifications ?? []).map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
  }

  function removeCertification(id: string) {
    setData((d) => ({ ...d, certifications: (d.certifications ?? []).filter((c) => c.id !== id) }));
  }

  return (
    <div className="space-y-10 max-w-xl mx-auto lg:mx-0">
      {plan === "free" && rewrites && Number.isFinite(rewrites.limit) && (
        <div className="bg-white border border-rule rounded-xl p-3 flex items-center justify-between text-xs">
          <span className="text-ink-soft">
            AI bullet/summary rewrites:{" "}
            <strong className="text-ink">
              {Math.min(rewrites.used, rewrites.limit)} of {rewrites.limit}
            </strong>{" "}
            free uses
          </span>
          {rewrites.used >= rewrites.limit ? (
            <Link href="/pricing" className="text-brand-blue font-medium hover:underline">Upgrade for unlimited →</Link>
          ) : (
            <span className="text-ink-soft">{rewrites.limit - rewrites.used} left</span>
          )}
        </div>
      )}
      <MarketPicker data={data} setData={setData} />
      <FresherPanel data={data} setData={setData} guest={guest} allowance={fresher} period={period} />
      <ProgressChecklist data={data} />

      <DesignPanel data={data} setData={setData} template={template} setTemplate={setTemplate} plan={guest ? undefined : plan} />

      <Section title="Contact" id="section-contact">
        <div className="grid sm:grid-cols-2 gap-3">
          <Input label="Full name" autoComplete="name" placeholder="Priya Sharma" value={data.contact.fullName} onChange={(v) => updateContact("fullName", v)} />
          <Input label="Email" type="email" autoComplete="email" placeholder="priya@email.com" value={data.contact.email} onChange={(v) => updateContact("email", v)} />
          <Input label="Phone" type="tel" autoComplete="tel" placeholder="+91 98765 43210" value={data.contact.phone ?? ""} onChange={(v) => updateContact("phone", v)} />
          <Input label="Location" autoComplete="address-level2" placeholder="Bengaluru, India" value={data.contact.location ?? ""} onChange={(v) => updateContact("location", v)} />
          <Input label="LinkedIn" type="url" placeholder="linkedin.com/in/yourname" value={data.contact.linkedin ?? ""} onChange={(v) => updateContact("linkedin", v)} />
          <Input label="Website" type="url" autoComplete="url" placeholder="yourname.com" value={data.contact.website ?? ""} onChange={(v) => updateContact("website", v)} />
        </div>
        <PersonalDetails data={data} setData={setData} />
      </Section>

      <Section title="Summary" id="section-summary">
        <SummaryField data={data} setData={setData} guest={guest} />
      </Section>

      <Section
        title="Experience"
        id="section-experience"
        action={
          <span className="inline-flex flex-wrap gap-2 justify-end">
            <AddButton onClick={() => setBreakMenu((o) => !o)} label="Career break" />
            <AddButton onClick={addExperience} label="Add role" />
          </span>
        }
      >
        {breakMenu && (
          <div role="group" aria-label="Reason for the career break" className="mb-4 bg-sand rounded-xl p-3">
            <p className="text-sm font-bold">Why was it? Pick one, then add the dates and what you did.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {BREAK_REASONS.map((r) => (
                <button key={r} type="button" onClick={() => addBreak(r)} className="min-h-10 px-3.5 rounded-full bg-white border-2 border-rule hover:border-ink text-sm font-bold">
                  {r}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-slate">You choose how much to say. “Personal reasons” is enough.</p>
          </div>
        )}
        {data.experience.length === 0 && (
          <EmptyHint onClick={addExperience} text="Add your most recent job first — internships and freelance work count too." />
        )}
        <div className="space-y-5">
          {data.experience.map((exp) => (
            <ExperienceCard
              key={exp.id}
              exp={exp}
              role={exp.role}
              guest={guest}
              market={data.customization?.market}
              onChange={(patch) => updateExperience(exp.id, patch)}
              onRemove={() => removeExperience(exp.id)}
            />
          ))}
        </div>
      </Section>

      <Section title="Education" id="section-education" action={<AddButton onClick={addEducation} label="Add school" />}>
        {data.education.length === 0 && (
          <EmptyHint onClick={addEducation} text="Add your degree, college or school." />
        )}
        <div className="space-y-3">
          {data.education.map((edu) => (
            <div key={edu.id} className="bg-white border border-rule rounded-xl p-3 space-y-2">
              <div className="grid sm:grid-cols-2 gap-2">
                <Input label="School / college" value={edu.school} onChange={(v) => updateEducation(edu.id, { school: v })} />
                <Input label="Degree" placeholder="B.Tech, Computer Science" value={edu.degree} onChange={(v) => updateEducation(edu.id, { degree: v })} />
                <Input label="Grade (optional)" placeholder="CGPA 8.4/10 or 72%" value={edu.grade ?? ""} onChange={(v) => updateEducation(edu.id, { grade: v })} />
                <Input label="Location (optional)" placeholder="Pune, India" value={edu.location ?? ""} onChange={(v) => updateEducation(edu.id, { location: v })} />
                <MonthYearInput
                  label="Start"
                  value={edu.startDate}
                  onChange={(v) => updateEducation(edu.id, { startDate: v, ...(endsBeforeStart(v, edu.endDate) ? { endDate: "" } : {}) })}
                />
                <MonthYearInput
                  label="End (or expected)"
                  value={edu.endDate}
                  min={edu.startDate}
                  max="expected"
                  onChange={(v) => updateEducation(edu.id, { endDate: v })}
                />
              </div>
              <DateProblem start={edu.startDate} end={edu.endDate} endMayBeFuture />
              <button onClick={() => removeEducation(edu.id)} className="min-h-10 text-sm font-bold text-red-600 hover:underline">
                Remove
              </button>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Skills" id="section-skills">
        {(data.skillGroups ?? []).length > 0 ? (
          <SkillGroupsEditor data={data} setData={setData} />
        ) : (
          <CommaListInput
            value={data.skills}
            onChange={(skills) => setData((d) => ({ ...d, skills }))}
            label="Skills"
            placeholder="Comma-separated, e.g. Python, Excel, Project management"
          />
        )}
        <GuideCount guide={skillsGuide(data.skills)} />
        {(data.skillGroups ?? []).length > 0 ? (
          <button
            type="button"
            onClick={() => setData((d) => ({ ...d, skillGroups: undefined }))}
            className="min-h-10 text-sm font-bold text-slate hover:text-ink hover:underline"
          >
            Stop grouping (keep all skills in one list)
          </button>
        ) : (
          <button
            type="button"
            onClick={() =>
              setData((d) =>
                withSkillGroups(d, [
                  { id: crypto.randomUUID(), name: "", skills: d.skills },
                  { id: crypto.randomUUID(), name: "", skills: [] },
                ])
              )
            }
            className="min-h-10 text-sm font-bold text-brand-blue hover:underline"
          >
            + Group skills by type (e.g. Frontend: React, Next.js)
          </button>
        )}
      </Section>

      <div className="pt-2 border-t border-rule">
        <p className="text-xs text-ink-soft mb-6">
          Optional sections — add the ones that help your story. Empty sections don&apos;t appear on your resume.
        </p>
        <div className="space-y-8">
          <Section title="Projects" id="section-projects" action={<AddButton onClick={addProject} label="Add project" />}>
            <div className="space-y-3">
              {(data.projects ?? []).map((p) => (
                <div key={p.id} className="bg-white border border-rule rounded-xl p-3 space-y-2">
                  <div className="grid sm:grid-cols-2 gap-2">
                    <Input label="Project name" value={p.name} onChange={(v) => updateProject(p.id, { name: v })} />
                    <Input label="Link (optional)" type="url" placeholder="github.com/you/project" value={p.link ?? ""} onChange={(v) => updateProject(p.id, { link: v })} />
                  </div>
                  <Input label="Tech used (optional)" placeholder="Next.js · PostgreSQL · AWS S3" value={p.tech ?? ""} onChange={(v) => updateProject(p.id, { tech: v })} />
                  <label className="block">
                    <span className="text-sm font-bold text-slate">Short description (optional)</span>
                    <RichTextarea
                      value={p.description}
                      onChange={(v) => updateProject(p.id, { description: v })}
                      rows={2}
                      className="mt-1 w-full border-2 border-rule rounded-xl px-3 py-2.5 text-[15px] bg-white focus:outline-none focus:border-brand-blue"
                    />
                  </label>
                  <LineListInput
                    value={p.bullets ?? []}
                    onChange={(bullets) => updateProject(p.id, { bullets })}
                    label="Bullet points (optional)"
                    placeholder={"One per line: what you built and the result, e.g.\nBuilt a search tool that answers in under 2 seconds"}
                  />
                  <button onClick={() => removeProject(p.id)} className="min-h-10 text-sm font-bold text-red-600 hover:underline">Remove</button>
                </div>
              ))}
            </div>
          </Section>

          <Section title="Certifications" id="section-certifications" action={<AddButton onClick={addCertification} label="Add certification" />}>
            <div className="space-y-3">
              {(data.certifications ?? []).map((c) => (
                <div key={c.id} className="bg-white border border-rule rounded-xl p-3 space-y-2">
                  <div className="grid sm:grid-cols-3 gap-2">
                    <Input label="Certification" placeholder="AWS Solutions Architect" value={c.name} onChange={(v) => updateCertification(c.id, { name: v })} />
                    <Input label="Issued by" placeholder="Amazon Web Services" value={c.issuer ?? ""} onChange={(v) => updateCertification(c.id, { issuer: v })} />
                    <MonthYearInput label="Date" value={c.date ?? ""} onChange={(v) => updateCertification(c.id, { date: v })} max="now" />
                  </div>
                  <button onClick={() => removeCertification(c.id)} className="min-h-10 text-sm font-bold text-red-600 hover:underline">Remove</button>
                </div>
              ))}
            </div>
          </Section>

          <Section title="Achievements & awards" id="section-achievements">
            <LineListInput
              value={data.achievements ?? []}
              onChange={(achievements) => setData((d) => ({ ...d, achievements }))}
              label="Achievements and awards"
              placeholder={"One per line, e.g.\nEmployee of the Quarter, Q2 2025\nWon Smart India Hackathon 2023"}
            />
          </Section>

          <Section title="Languages" id="section-languages">
            <CommaListInput
              value={data.languages ?? []}
              onChange={(languages) => setData((d) => ({ ...d, languages }))}
              label="Languages"
              placeholder="e.g. English (fluent), Hindi (native), German (basic)"
            />
            <LanguageLevels data={data} setData={setData} />
          </Section>

          <CustomSectionsEditor data={data} setData={setData} />
        </div>
      </div>
      <PrivacyNote className="pt-2 border-t border-rule" />

    </div>
  );
}

// ---------- Auto-growing text box ----------

/** A textarea that grows to fit its text (wrapped lines included), so a whole letter shows without scrolling inside the box. */
function AutoGrowTextarea({ value, onChange, className }: { value: string; onChange: (v: string) => void; className?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight + 4}px`;
    };
    fit();
    // Re-fit when the box changes width (phone rotation, window resize); height changes are our own.
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== width) {
        width = el.clientWidth;
        fit();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [value]);
  return <textarea ref={ref} value={value} onChange={(e) => onChange(e.target.value)} rows={8} className={className} />;
}

// ---------- Promotions and skill groups ----------

/** Earlier titles at the same company, so promotions don't repeat the company. */
function EarlierRolesEditor({ exp, onChange }: { exp: ExperienceEntry; onChange: (patch: Partial<ExperienceEntry>) => void }) {
  const roles = exp.earlierRoles ?? [];
  const set = (next: EarlierRole[]) => onChange({ earlierRoles: next.length ? next : undefined });
  const patch = (id: string, p: Partial<EarlierRole>) => set(roles.map((r) => (r.id === id ? { ...r, ...p } : r)));
  return (
    <div className="space-y-2">
      {roles.length > 0 && (
        <p className="text-xs text-ink-soft">Earlier titles at this company. The bullets below cover your whole time here.</p>
      )}
      {roles.map((r) => (
        <div key={r.id} className="bg-cream border border-rule rounded-xl p-3 space-y-2">
          <div className="grid sm:grid-cols-2 gap-2">
            <div className="sm:col-span-2">
              <Input label="Earlier job title" placeholder="Project Manager" value={r.role} onChange={(v) => patch(r.id, { role: v })} />
            </div>
            <MonthYearInput
              label="Start"
              value={r.startDate}
              onChange={(v) => patch(r.id, { startDate: v, ...(endsBeforeStart(v, r.endDate) ? { endDate: "" } : {}) })}
            />
            <MonthYearInput label="End" value={r.endDate} min={r.startDate} onChange={(v) => patch(r.id, { endDate: v })} />
          </div>
          <DateProblem start={r.startDate} end={r.endDate} />
          <button type="button" onClick={() => set(roles.filter((x) => x.id !== r.id))} className="min-h-10 text-sm font-bold text-red-600 hover:underline">
            Remove this title
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => set([...roles, { id: crypto.randomUUID(), role: "", startDate: "", endDate: roles.at(-1)?.startDate || exp.startDate }])}
        className="min-h-10 text-sm font-bold text-brand-blue hover:underline"
      >
        + Promoted here? Add an earlier title
      </button>
    </div>
  );
}

/** Sections with the user's own heading (e.g. "Research experience"), each a list of items with bullets. */
function CustomSectionsEditor({ data, setData }: { data: ResumeData; setData: React.Dispatch<React.SetStateAction<ResumeData>> }) {
  const sections = data.customSections ?? [];
  const set = (next: CustomSection[]) => setData((d) => ({ ...d, customSections: next }));
  const patchSection = (id: string, p: Partial<CustomSection>) => set(sections.map((s) => (s.id === id ? { ...s, ...p } : s)));
  const newItem = (): CustomSectionItem => ({ id: crypto.randomUUID(), title: "", subtitle: "", startDate: "", endDate: "", bullets: [] });
  const addSection = () => set([...sections, { id: crypto.randomUUID(), heading: "", items: [newItem()] }]);
  return (
    <Section title="Your own sections" id="section-custom" action={<AddButton onClick={addSection} label="Add section" />}>
      <p className="text-xs text-ink-soft mb-3">
        Add a section with your own heading, e.g. Research experience, Relevant training or Volunteering.
      </p>
      <div className="space-y-3">
        {sections.map((s) => {
          const patchItem = (id: string, p: Partial<CustomSectionItem>) =>
            patchSection(s.id, { items: s.items.map((i) => (i.id === id ? { ...i, ...p } : i)) });
          return (
            <div key={s.id} className="bg-white border border-rule rounded-xl p-3 space-y-3">
              <Input label="Section heading" placeholder="Research experience" value={s.heading} onChange={(v) => patchSection(s.id, { heading: v })} />
              {s.items.map((item) => (
                <div key={item.id} className="bg-cream border border-rule rounded-xl p-3 space-y-2">
                  <div className="grid sm:grid-cols-2 gap-2">
                    <Input label="Title" placeholder="Research Assistant" value={item.title} onChange={(v) => patchItem(item.id, { title: v })} />
                    <Input label="Organisation (optional)" placeholder="IIT Delhi" value={item.subtitle ?? ""} onChange={(v) => patchItem(item.id, { subtitle: v })} />
                    <MonthYearInput
                      label="Start (optional)"
                      value={item.startDate ?? ""}
                      onChange={(v) => patchItem(item.id, { startDate: v, ...(endsBeforeStart(v, item.endDate ?? "") ? { endDate: "" } : {}) })}
                    />
                    <MonthYearInput label="End (optional)" value={item.endDate ?? ""} min={item.startDate ?? ""} onChange={(v) => patchItem(item.id, { endDate: v })} />
                  </div>
                  <DateProblem start={item.startDate ?? ""} end={item.endDate ?? ""} />
                  <LineListInput
                    value={item.bullets}
                    onChange={(bullets) => patchItem(item.id, { bullets })}
                    label="Bullet points"
                    placeholder={"One per line: what you did, e.g.\nStudied crop yields across 40 farms"}
                  />
                  <button
                    type="button"
                    onClick={() => patchSection(s.id, { items: s.items.filter((i) => i.id !== item.id) })}
                    className="min-h-10 text-sm font-bold text-red-600 hover:underline"
                  >
                    Remove this item
                  </button>
                </div>
              ))}
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => patchSection(s.id, { items: [...s.items, newItem()] })}
                  className="min-h-10 text-sm font-bold text-brand-blue hover:underline"
                >
                  + Add item
                </button>
                <button
                  type="button"
                  onClick={() => set(sections.filter((x) => x.id !== s.id))}
                  className="min-h-10 text-sm font-bold text-red-600 hover:underline"
                >
                  Remove section
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </Section>
  );
}

/** Skills in labelled groups. The flat skills list stays in step (see withSkillGroups). */
function SkillGroupsEditor({ data, setData }: { data: ResumeData; setData: React.Dispatch<React.SetStateAction<ResumeData>> }) {
  const groups = data.skillGroups ?? [];
  const save = (next: SkillGroup[]) => setData((d) => withSkillGroups(d, next));
  const inGroups = new Set(filledSkillGroups(data).flatMap((g) => g.skills.map((s) => s.trim().toLowerCase())));
  const ungrouped = data.skills.filter((s) => !inGroups.has(s.trim().toLowerCase()));
  return (
    <div className="space-y-3">
      {groups.map((g, i) => (
        <div key={g.id} className="bg-white border border-rule rounded-xl p-3 space-y-2">
          <Input
            label={`Group ${i + 1} name`}
            placeholder={["Frontend", "Databases", "Tools"][i % 3]}
            value={g.name}
            onChange={(v) => save(groups.map((x) => (x.id === g.id ? { ...x, name: v } : x)))}
          />
          <CommaListInput
            value={g.skills}
            onChange={(skills) => save(groups.map((x) => (x.id === g.id ? { ...x, skills } : x)))}
            label="Skills in this group"
            placeholder="Comma-separated, e.g. React, Next.js, Tailwind CSS"
          />
          <button type="button" onClick={() => save(groups.filter((x) => x.id !== g.id))} className="min-h-10 text-sm font-bold text-red-600 hover:underline">
            Remove group
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => save([...groups, { id: crypto.randomUUID(), name: "", skills: [] }])}
        className="min-h-10 text-sm font-bold text-brand-blue hover:underline"
      >
        + Add group
      </button>
      {ungrouped.length > 0 && (
        <p className="text-xs text-ink-soft">
          Not in a group yet, shown as &ldquo;Other&rdquo;: {ungrouped.join(", ")}.{" "}
          <button
            type="button"
            onClick={() => setData((d) => ({ ...d, skills: d.skills.filter((s) => inGroups.has(s.trim().toLowerCase())) }))}
            className="font-bold text-red-600 hover:underline"
          >
            Remove these
          </button>
        </p>
      )}
    </div>
  );
}

// ---------- Guided progress ----------
// A lightweight step guide at the top of the form: shows which core sections
// are done and jumps to the next one, so a blank form never feels like a wall.

function ProgressChecklist({ data }: { data: ResumeData }) {
  const steps = [
    { id: "section-contact", label: "Contact", done: Boolean(data.contact.fullName.trim() && data.contact.email.trim()) },
    { id: "section-summary", label: "Summary", done: data.summary.trim().length > 0 },
    {
      id: "section-experience",
      label: "Experience",
      done: data.experience.some((e) => e.role.trim() && e.bullets.some((b) => b.trim())),
    },
    { id: "section-education", label: "Education", done: data.education.some((e) => e.school.trim() || e.degree.trim()) },
    { id: "section-skills", label: "Skills", done: data.skills.length >= 3 },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done);

  function jump(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="bg-white border border-rule rounded-xl p-4">
      <div className="flex items-center justify-between mb-2">
        <p className="font-extrabold">
          {doneCount === steps.length ? "All core sections done ✓" : `Step ${doneCount + 1} of ${steps.length}`}
        </p>
        {next && (
          <button onClick={() => jump(next.id)} className="min-h-10 text-sm text-brand-blue font-bold hover:underline">
            Next: {next.label} →
          </button>
        )}
      </div>
      <div className="h-2.5 bg-sand rounded-full overflow-hidden mb-3">
        <div className="h-full bg-brand-blue rounded-full transition-all" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {steps.map((s) => (
          <button
            key={s.id}
            onClick={() => jump(s.id)}
            className={`inline-flex items-center min-h-9 text-sm font-bold px-3 rounded-full border-2 ${
              s.done ? "bg-brand-blue-soft border-transparent text-brand-blue-deep" : "border-rule text-slate hover:border-ink"
            }`}
          >
            {s.done ? "✓ " : ""}
            {s.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function EmptyHint({ text, onClick }: { text: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="w-full text-left text-[15px] text-slate border-2 border-dashed border-[#C9D1E3] rounded-2xl px-4 py-4 hover:border-brand-blue hover:text-ink bg-white/60"
    >
      + {text}
    </button>
  );
}

/** Shown in place of a real AI call when nobody is signed in - an explanation, not an error. */
const GUEST_AI_KEY = "lettr_guest_ai_used";

/** Learning loop: tell the server whether an AI suggestion was kept, edited or rejected. Fire and forget. */
function sendAiFeedback(body: {
  feature: "bullets" | "summary";
  action: "kept" | "edited" | "rejected";
  input?: string;
  suggestion?: string;
  final?: string;
  names?: string[];
  companies?: string[];
}) {
  fetch("/api/ai/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: true }).catch(
    () => {}
  );
}

function guestAiUsed(): boolean {
  try {
    return window.localStorage.getItem(GUEST_AI_KEY) === "1";
  } catch {
    return false;
  }
}

/** A visitor's one free AI rewrite (before signing up). Returns options, or null with the hint to show. */
async function guestRewrite(body: unknown): Promise<{ options: string[] } | { error: string }> {
  try {
    const res = await fetch("/api/ai/guest-rewrite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const out = await res.json().catch(() => ({}));
    if (res.ok || res.status === 429) {
      try {
        window.localStorage.setItem(GUEST_AI_KEY, "1");
      } catch {
        // storage blocked
      }
    }
    if (!res.ok) return { error: out.error ?? "Couldn't rewrite that right now." };
    return { options: out.options as string[] };
  } catch {
    return { error: "Couldn't reach the server. Try again." };
  }
}

function AiSignInHint({ used = true }: { used?: boolean }) {
  return (
    <p className="text-xs text-ink-soft mt-1.5 bg-brand-blue-soft rounded-xl px-2 py-1.5">
      ✦ {used ? "That was your free AI rewrite. " : ""}AI writing is free with an account ({FREE_AI_REWRITES} rewrites included).{" "}
      <Link href="/signup?continue=builder" className="text-brand-blue font-medium hover:underline">
        Create a free account
      </Link>{" "}
      — your draft comes with you.
    </p>
  );
}

function SummaryField({
  data,
  setData,
  guest = false,
}: {
  data: ResumeData;
  setData: React.Dispatch<React.SetStateAction<ResumeData>>;
  guest?: boolean;
}) {
  const [options, setOptions] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSignInHint, setShowSignInHint] = useState(false);
  const [pickedSummary, setPickedSummary] = useState<string | null>(null);
  const fb = (b: Omit<Parameters<typeof sendAiFeedback>[0], "feature" | "names" | "companies">) =>
    !guest &&
    sendAiFeedback({ ...b, feature: "summary", names: [data.contact.fullName].filter(Boolean), companies: data.experience.map((e) => e.company).filter(Boolean) });

  async function generate() {
    if (guest) {
      if (guestAiUsed()) {
        setShowSignInHint(true);
        return;
      }
      setLoading(true);
      const out = await guestRewrite({
        kind: "summary",
        role: data.experience[0]?.role,
        experience: data.experience.map((e) => ({ role: e.role, company: e.company, startDate: e.startDate, endDate: e.endDate, bullets: e.bullets })),
        skills: data.skills,
        market: data.customization?.market,
      });
      setLoading(false);
      if ("options" in out) setOptions(out.options);
      else setShowSignInHint(true);
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/ai/generate-summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ experience: data.experience, skills: data.skills, targetRole: data.experience[0]?.role, market: data.customization?.market }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) setOptions(body.options);
      else setError(body.error ?? "Couldn't generate summary options.");
    } catch {
      setError("Couldn't reach the server. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <div className="flex gap-2 items-start">
        <RichTextarea
          value={data.summary}
          onChange={(v) => setData((d) => ({ ...d, summary: v }))}
          onBlur={() => {
            if (pickedSummary && data.summary !== pickedSummary) {
              fb({ action: "edited", suggestion: pickedSummary, final: data.summary });
              setPickedSummary(null);
            }
          }}
          aria-label="Summary"
          rows={3}
          placeholder="2-3 sentence pitch: your role, years of experience, and what you're great at."
          className="w-full border-2 border-rule rounded-xl px-3 py-2.5 text-[15px] bg-white focus:outline-none focus:border-brand-blue"
        />
        <button
          onClick={generate}
          disabled={loading}
          title="Generate with AI"
          className="mt-9 btn-press inline-flex items-center min-h-10 px-3.5 rounded-full bg-brand-blue text-white text-sm font-bold shadow-[0_3px_0_var(--brand-blue-deep)] disabled:opacity-50 shrink-0"
        >
          {loading ? "…" : "✦ AI"}
        </button>
      </div>
      <GuideCount guide={summaryGuide(data.summary)} />
      {showSignInHint && <AiSignInHint />}
      {error && (
        <p className="text-xs text-red-600 mt-1">
          {error}{" "}
          {error.toLowerCase().includes("upgrade") && (
            <Link href="/pricing" className="underline font-medium">See Premium →</Link>
          )}
        </p>
      )}
      {options.length > 0 && (
        <div className="mt-1.5 space-y-1">
          {options.map((opt, i) => (
            <button
              key={i}
              onClick={() => {
                fb({ action: "kept", input: data.summary, suggestion: opt });
                setPickedSummary(opt);
                setData((d) => ({ ...d, summary: opt }));
                setOptions([]);
              }}
              className="block w-full text-left text-sm bg-gold-soft border-2 border-transparent rounded-xl px-3 py-2.5 hover:border-gold-deep"
            >
              {opt}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              fb({ action: "rejected", input: data.summary, suggestion: options.join(" | ") });
              setOptions([]);
            }}
            className="min-h-9 text-xs font-bold text-slate hover:text-ink"
          >
            None of these
          </button>
        </div>
      )}
    </div>
  );
}

function ExperienceCard({
  exp,
  role,
  guest = false,
  market,
  onChange,
  onRemove,
}: {
  exp: ExperienceEntry;
  role: string;
  guest?: boolean;
  market?: ResumeCustomization["market"];
  onChange: (patch: Partial<ExperienceEntry>) => void;
  onRemove: () => void;
}) {
  const [signInHintFor, setSignInHintFor] = useState<number | null>(null);
  const [aiOptions, setAiOptions] = useState<Record<number, string[]>>({});
  const [loadingBullet, setLoadingBullet] = useState<number | null>(null);
  const [bulletError, setBulletError] = useState<Record<number, string>>({});
  // Optional "what changed because of it?" note per bullet, sent with the AI request only.
  const [details, setDetails] = useState<Record<number, string>>({});
  const [detailOpen, setDetailOpen] = useState<Record<number, boolean>>({});
  // The suggestion picked for each bullet, to notice if it's edited afterwards.
  const [picked, setPicked] = useState<Record<number, { input: string; suggestion: string }>>({});
  const fb = (b: Omit<Parameters<typeof sendAiFeedback>[0], "feature" | "companies">) =>
    !guest && sendAiFeedback({ ...b, feature: "bullets", companies: exp.company ? [exp.company] : [] });

  function updateBullet(index: number, value: string) {
    const bullets = [...exp.bullets];
    bullets[index] = value;
    onChange({ bullets });
  }

  function addBullet() {
    onChange({ bullets: [...exp.bullets, ""] });
  }

  function removeBullet(index: number) {
    onChange({ bullets: exp.bullets.filter((_, i) => i !== index) });
  }

  async function polish(index: number) {
    const bullet = exp.bullets[index];
    if (!bullet?.trim()) {
      // Was previously a silent no-op here - clicking AI on an empty
      // bullet did nothing with zero feedback, which just looked broken.
      setBulletError((e) => ({ ...e, [index]: "Write something first, then click AI to polish it." }));
      return;
    }
    if (guest) {
      if (guestAiUsed()) {
        setSignInHintFor(index);
        return;
      }
      setLoadingBullet(index);
      const out = await guestRewrite({ kind: "bullet", text: bullet, role: role || undefined, detail: details[index]?.trim() || undefined, market });
      setLoadingBullet(null);
      if ("options" in out) setAiOptions((o) => ({ ...o, [index]: out.options }));
      else setSignInHintFor(index);
      return;
    }
    setBulletError((e) => ({ ...e, [index]: "" }));
    setLoadingBullet(index);
    try {
      const res = await fetch("/api/ai/generate-bullets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roughBullet: bullet, role: role || "professional", detail: details[index]?.trim() || undefined, market }),
      });
      const body = await res.json();
      if (res.ok) setAiOptions((o) => ({ ...o, [index]: body.options }));
      else setBulletError((e) => ({ ...e, [index]: body.error ?? "Couldn't generate suggestions." }));
    } catch {
      setBulletError((e) => ({ ...e, [index]: "Couldn't reach the server. Try again." }));
    } finally {
      setLoadingBullet(null);
    }
  }

  return (
    <div className="bg-white border-2 border-rule rounded-2xl p-4 sm:p-5 space-y-3">
      <div className="grid sm:grid-cols-2 gap-2">
        <Input label="Job title" placeholder="Marketing Manager" value={exp.role} onChange={(v) => onChange({ role: v })} />
        <Input label={isCareerBreak(exp) ? "Reason" : "Company"} value={exp.company} onChange={(v) => onChange({ company: v })} />
        <MonthYearInput
          label="Start"
          value={exp.startDate}
          onChange={(v) => onChange({ startDate: v, ...(endsBeforeStart(v, exp.endDate) ? { endDate: "" } : {}) })}
        />
        <MonthYearInput label="End" value={exp.endDate} min={exp.startDate} onChange={(v) => onChange({ endDate: v })} allowPresent />
      </div>
      <DateProblem start={exp.startDate} end={exp.endDate} />
      <label className="block">
        <span className="text-sm font-bold text-slate">Group heading (optional)</span>
        <input
          list="exp-group-options"
          value={exp.group ?? ""}
          maxLength={MAX_GROUP_LENGTH}
          placeholder="e.g. Overseas experience"
          onChange={(e) => onChange({ group: e.target.value || undefined })}
          className="mt-1 w-full border-2 border-rule rounded-xl px-3 min-h-11 text-[15px] bg-white placeholder:text-ink-soft/50 focus:outline-none focus:border-brand-blue"
        />
        <datalist id="exp-group-options">
          <option value="Overseas experience" />
          <option value="Earlier experience" />
          <option value="Additional experience" />
          <option value="Volunteer experience" />
        </datalist>
        <span className="text-xs text-ink-soft">Jobs with the same heading print together, after your other jobs.</span>
      </label>
      <EarlierRolesEditor exp={exp} onChange={onChange} />
      <p className="text-xs text-ink-soft">
        Bullets: what you did + the result, with a number if you can (&ldquo;Cut onboarding time 30%&rdquo;).
      </p>

      <div className="space-y-2">
        {exp.bullets.map((b, i) => (
          <div key={i}>
            <div className="flex gap-2 items-start">
              <RichTextarea
                value={b}
                onChange={(v) => updateBullet(i, v)}
                onBlur={() => {
                  const p = picked[i];
                  if (p && b !== p.suggestion) {
                    fb({ action: "edited", input: p.input, suggestion: p.suggestion, final: b });
                    setPicked((x) => {
                      const next = { ...x };
                      delete next[i];
                      return next;
                    });
                  }
                }}
                rows={2}
                aria-label={`Bullet ${i + 1}`}
                placeholder={i === 0 ? "e.g. Launched referral program that brought in 1,200 new users in 3 months" : ""}
                className="w-full border-2 border-rule rounded-xl px-3 py-2 text-[15px] bg-white focus:outline-none focus:border-brand-blue"
              />
              <div className="flex flex-col gap-1 pt-9">
                <button
                  onClick={() => polish(i)}
                  disabled={loadingBullet === i}
                  title="Rewrite with AI"
                  className="btn-press inline-flex items-center min-h-10 px-3.5 rounded-full bg-brand-blue text-white text-sm font-bold shadow-[0_3px_0_var(--brand-blue-deep)] disabled:opacity-50"
                >
                  {loadingBullet === i ? "…" : "✦ AI"}
                </button>
                <button onClick={() => removeBullet(i)} className="inline-flex items-center justify-center min-h-10 min-w-10 px-2 text-sm font-bold text-red-600 rounded-full hover:bg-red-50" aria-label="Remove bullet" title="Remove bullet">
                  ✕
                </button>
              </div>
            </div>
            {detailOpen[i] ? (
              <label className="block mt-1.5">
                <span className="text-xs font-bold text-slate">What changed because of it? (optional)</span>
                <input
                  value={details[i] ?? ""}
                  maxLength={300}
                  onChange={(e) => setDetails((d) => ({ ...d, [i]: e.target.value }))}
                  placeholder="A number, a time saved, a person who noticed"
                  className="mt-1 w-full border-2 border-rule rounded-xl px-3 min-h-10 text-sm bg-white placeholder:text-ink-soft/50 focus:outline-none focus:border-brand-blue"
                />
              </label>
            ) : (
              <button type="button" onClick={() => setDetailOpen((o) => ({ ...o, [i]: true }))} className="min-h-9 text-xs font-bold text-brand-blue hover:underline">
                + Add what changed
              </button>
            )}
            {signInHintFor === i && <AiSignInHint />}
            {bulletError[i] && (
              <p className="text-xs text-red-600 mt-1">
                {bulletError[i]}{" "}
                {bulletError[i].toLowerCase().includes("upgrade") && (
                  <Link href="/pricing" className="underline font-medium">See Premium →</Link>
                )}
              </p>
            )}
            {aiOptions[i] && (
              <div className="mt-1.5 space-y-1">
                {aiOptions[i].map((opt, oi) => (
                  <button
                    key={oi}
                    onClick={() => {
                      fb({ action: "kept", input: b, suggestion: opt });
                      setPicked((x) => ({ ...x, [i]: { input: b, suggestion: opt } }));
                      updateBullet(i, opt);
                      setAiOptions((o) => ({ ...o, [i]: [] }));
                    }}
                    className="block w-full text-left text-sm bg-gold-soft border-2 border-transparent rounded-xl px-3 py-2.5 hover:border-gold-deep"
                  >
                    {opt}
                  </button>
                ))}
                {aiOptions[i].length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      fb({ action: "rejected", input: b, suggestion: aiOptions[i].join(" | ") });
                      setAiOptions((o) => ({ ...o, [i]: [] }));
                    }}
                    className="min-h-9 text-xs font-bold text-slate hover:text-ink"
                  >
                    None of these
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button onClick={addBullet} className="min-h-10 text-sm font-bold text-brand-blue hover:underline">
            + Add bullet
          </button>
          <GuideCount guide={bulletsGuide(exp.bullets)} className="mt-0" />
        </div>
      </div>

      <button onClick={onRemove} className="min-h-10 text-sm font-bold text-red-600 hover:underline">
        Remove role
      </button>
    </div>
  );
}

// ---------- AI Agent panel ----------

type ChatMessage = { role: "user" | "assistant"; content: string; actions?: string[] };

function AgentPanel({
  data,
  setData,
}: {
  data: ResumeData;
  setData: React.Dispatch<React.SetStateAction<ResumeData>>;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [usage, setUsage] = useState<{ used: number; limit: number } | null>(null);

  async function send() {
    const text = input.trim();
    if (!text || loading) return;
    setInput("");
    const nextMessages: ChatMessage[] = [...messages, { role: "user", content: text }];
    setMessages(nextMessages);
    setLoading(true);

    try {
      const res = await fetch("/api/ai/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resumeData: data,
          history: nextMessages.map((m) => ({ role: m.role, content: m.content })),
          userMessage: text,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (body.usage) setUsage(body.usage);
      if (!res.ok || !body.resumeData) {
        setMessages((m) => [
          ...m,
          { role: "assistant", content: body.error ?? "Something went wrong and nothing was changed. Please try again." },
        ]);
        return;
      }
      setData(body.resumeData);
      setMessages((m) => [...m, { role: "assistant", content: body.reply || "Done.", actions: body.actionsTaken }]);
    } catch {
      setMessages((m) => [
        ...m,
        { role: "assistant", content: "Couldn't reach the server, so nothing was changed. Check your connection and try again." },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-xl flex flex-col h-full">
      <div className="bg-white border border-rule rounded-xl p-4 mb-3">
        <p className="text-xs uppercase tracking-wide text-brand-blue font-bold mb-1">AI Resume Agent</p>
        <p className="text-sm text-ink-soft">
          Tell it what to change — &quot;tighten my summary&quot;, &quot;add a bullet about the Q3 migration
          project&quot;, &quot;remove my second job&quot; — and it edits the resume directly. Changes save automatically.
        </p>
      </div>

      <div className="flex-1 space-y-3 mb-3" aria-live="polite">
        {messages.map((m, i) => (
          <div key={i} className={m.role === "user" ? "text-right" : ""}>
            <div
              className={`inline-block max-w-[85%] text-left rounded-xl px-3 py-2 text-sm ${
                m.role === "user" ? "bg-ink text-paper" : "bg-white border border-rule"
              }`}
            >
              {m.role === "user" ? <p className="whitespace-pre-wrap">{m.content}</p> : <ChatText text={m.content} />}
              {m.actions && m.actions.length > 0 && (
                <ul className="mt-2 pt-2 border-t border-rule/40 space-y-0.5">
                  {m.actions.map((a, ai) => (
                    <li key={ai} className="text-xs text-brand-blue flex items-start gap-1">
                      <span aria-hidden="true">✓</span> <span>{a}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ))}
        {loading && <p className="text-sm text-ink-soft">Thinking…</p>}
      </div>

      {usage && usage.limit - usage.used <= 20 && (
        <p className="text-xs text-ink-soft mb-2">
          {Math.max(0, usage.limit - usage.used)} of {usage.limit} AI Agent messages left this month.
        </p>
      )}

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          aria-label="Message to the AI Resume Agent"
          placeholder="e.g. Add a bullet about leading the migration"
          className="flex-1 min-w-0 border-2 border-rule rounded-xl px-3 min-h-11 text-[15px] bg-white focus:outline-none focus:border-brand-blue"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="btn-press inline-flex items-center min-h-11 px-5 rounded-full bg-brand-blue text-white text-sm font-bold shadow-[0_3px_0_var(--brand-blue-deep)] disabled:opacity-60"
        >
          {loading ? "…" : "Send"}
        </button>
      </form>
    </div>
  );
}

/**
 * The agent writes plain text, but sometimes slips into light markdown
 * ("**Summary**", "- item"). Show that as real bold text and bullet lines
 * instead of stray asterisks.
 */
function ChatText({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const inline = (line: string) =>
    line.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
      /^\*\*[^*]+\*\*$/.test(part) ? <strong key={i}>{part.slice(2, -2)}</strong> : <span key={i}>{part.replace(/(^|\s)\*(\S[^*]*\S|\S)\*(?=\s|$|[.,!?])/g, "$1$2")}</span>
    );
  return (
    <div className="space-y-1">
      {lines.map((line, i) => {
        const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
        if (bullet) {
          return (
            <p key={i} className="pl-4 relative before:content-['•'] before:absolute before:left-1">
              {inline(bullet[1])}
            </p>
          );
        }
        const heading = line.match(/^\s*#{1,6}\s+(.*)$/);
        if (heading) return <p key={i} className="font-bold">{inline(heading[1])}</p>;
        return line.trim() ? <p key={i}>{inline(line)}</p> : <div key={i} className="h-1" aria-hidden="true" />;
      })}
    </div>
  );
}

// ---------- Score panel (Rezi Score) ----------

export function ScorePanel({
  data,
  plan,
  setData,
  guest = false,
  aiFixes,
  period,
}: {
  data: ResumeData;
  plan: Plan;
  /** Passed where the resume can be edited; without it no fix buttons are shown. */
  setData?: React.Dispatch<React.SetStateAction<ResumeData>>;
  guest?: boolean;
  /** AI fixes left. Only passed on the free plan; Premium is unlimited. */
  aiFixes?: Allowance;
  period?: UsagePeriod;
}) {
  const result = scoreResumeQuality(data);
  const isPro = plan === "pro";

  return (
    <div className="max-w-xl space-y-4">
      <div className="bg-white border border-rule rounded-xl p-6">
        <div className="flex items-center gap-4">
          <ScoreRing value={result.overall} size={80} strokeWidth={8} />
          <div>
            <p className="font-brand font-bold text-lg">Resume Score</p>
            <p className="text-sm text-ink-soft">
              {
                {
                  strong: "Strong resume — minor polish left.",
                  solid: "Solid start — a few gaps to close.",
                  "needs-work": "Needs work — follow the tips below.",
                  early: "Early stage — fill in more sections on the Edit tab.",
                }[resumeScoreLevel(result.overall)]
              }
            </p>
          </div>
        </div>
      </div>

      {setData && <FixesPanel data={data} setData={setData} guest={guest} allowance={aiFixes} period={period} />}

      {!isPro && (() => {
        // Free users still get the single most useful next step - a score
        // with zero guidance is frustrating. The full per-section breakdown
        // stays Premium.
        const topTip = [...result.sections].sort((a, b) => a.score - b.score).find((sec) => sec.tips.length > 0);
        return (
          <>
            {topTip && (
              <div className="bg-white border border-rule rounded-xl p-4">
                <p className="text-xs uppercase tracking-wide text-brand-blue font-medium mb-1">Your next best fix</p>
                <p className="text-sm">
                  <span className="font-medium">{topTip.label}:</span> {topTip.tips[0]}
                </p>
              </div>
            )}
            <div className="bg-white border border-rule rounded-xl p-4 text-sm text-ink-soft flex items-center justify-between gap-3">
              <span>Premium shows a section-by-section breakdown with every tip.</span>
              <Link href="/pricing" className="text-brand-blue font-medium hover:underline shrink-0">
                See Premium →
              </Link>
            </div>
          </>
        );
      })()}

      {isPro && (
        <div className="space-y-3">
          {result.sections.map((s) => (
            <div key={s.key} className="bg-white border border-rule rounded-xl p-4">
              <div className="flex items-center justify-between mb-1">
                <span className="font-medium text-sm">{s.label}</span>
                <span className="font-bold text-sm text-brand-blue">{s.score}</span>
              </div>
              <div className="h-1.5 bg-sand rounded-full overflow-hidden mb-2">
                <div className="h-full bg-brand-blue" style={{ width: `${s.score}%` }} />
              </div>
              {s.tips.length > 0 && (
                <ul className="space-y-1 mt-2">
                  {s.tips.map((tip, i) => (
                    <li key={i} className="text-xs text-ink-soft pl-3 relative before:content-['•'] before:absolute before:left-0">
                      {tip}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- Job match panel ----------

// ---------- Cover letter panel ----------

function CoverLetterPanel({
  data,
  plan,
  allowance,
  period = "lifetime",
  jd,
  setJd,
  company,
  setCompany,
}: {
  data: ResumeData;
  plan: Plan;
  allowance?: Allowance;
  period?: "lifetime" | "month";
  /** The job post, shared with the ATS score tab. */
  jd: string;
  setJd: (v: string) => void;
  company: string;
  setCompany: (v: string) => void;
}) {
  const [letter, setLetter] = useState("");
  // Stays true once a letter is written, so the box doesn't vanish if someone clears the text while editing.
  const [hasLetter, setHasLetter] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [upgrade, setUpgrade] = useState(false);
  const [reused, setReused] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  async function generate(fresh = false) {
    if (!jd.trim() || jd.trim().length < 10) {
      setError("Paste the job post first.");
      return;
    }
    setLoading(true);
    setError(null);
    setUpgrade(false);
    try {
      const res = await fetch("/api/ai/cover-letter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resume: data, jobDescription: jd, companyName: company.trim() || undefined, fresh }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        setLetter(body.letter);
        setHasLetter(true);
        setReused(Boolean(body.reused));
        setRemaining(typeof body.remaining === "number" ? body.remaining : null);
      } else {
        setError(body.error ?? "Couldn't generate a cover letter.");
        setUpgrade(Boolean(body.upgradeRequired));
      }
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  async function copyLetter() {
    try {
      await navigator.clipboard.writeText(letter);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setError("Couldn't copy automatically. Select the letter and copy it by hand.");
    }
  }

  return (
    <div className="max-w-xl space-y-4">
      {plan === "free" && (
        <p className="text-sm text-slate bg-white border border-rule rounded-xl px-4 py-3">
          {period === "lifetime"
            ? `Free plan: ${allowance?.limit ?? 1} free cover letter${(allowance?.limit ?? 1) === 1 ? "" : "s"}${allowance && allowance.used >= allowance.limit ? " (used)" : ""}.`
            : `Free plan: ${allowance?.limit ?? 3} cover letters a month.`}{" "}
          <Link href="/pricing" className="font-bold text-brand-blue underline">
            Premium
          </Link>{" "}
          includes unlimited cover letters (fair-use limits apply) and uses our best writing model.
        </p>
      )}
      <Section title="Target role">
        <Input label="Company (optional)" value={company} onChange={setCompany} />
        <label className="block mt-3">
          <span className="text-sm font-bold text-slate">Job post</span>
          <textarea
            value={jd}
            onChange={(e) => setJd(e.target.value)}
            rows={8}
            placeholder="Paste the job description…"
            className="mt-1 w-full border-2 border-rule rounded-xl px-3 py-2.5 text-[15px] bg-white focus:outline-none focus:border-brand-blue"
          />
        </label>
        <p className="text-xs text-slate mt-1">The same job post is used on the ATS score tab, so you only paste it once.</p>
        <button
          onClick={() => generate(false)}
          disabled={loading}
          className="btn-press mt-3 inline-flex items-center min-h-11 px-5 rounded-full bg-brand-blue text-white text-sm font-bold shadow-[0_4px_0_var(--brand-blue-deep)] disabled:opacity-60"
        >
          {loading ? "Writing…" : "✦ Generate cover letter"}
        </button>
        {error && (
          <p className="text-sm text-red-600 mt-2" role="alert">
            {error}{" "}
            {upgrade && (
              <Link href="/pricing" className="font-bold underline">
                See Premium
              </Link>
            )}
          </p>
        )}
      </Section>

      {hasLetter && (
        <div className="bg-white border border-rule rounded-xl p-5" aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <p className="text-xs text-ink-soft">
              {reused
                ? "Same resume and job post as last time, so here's the letter we already wrote."
                : remaining !== null
                ? `${remaining} free cover letter${remaining === 1 ? "" : "s"} left${period === "month" ? " this month" : ""}.`
                : "Read it through and make it yours before you send it."}
            </p>
            <div className="flex gap-1">
              <button
                onClick={() => generate(true)}
                disabled={loading}
                className="min-h-10 px-3 rounded-lg text-xs font-bold text-brand-blue hover:bg-cream disabled:opacity-60"
              >
                {loading ? "Writing…" : "Write another version"}
              </button>
              <button onClick={() => void copyLetter()} className="min-h-10 px-3 rounded-lg text-xs font-bold text-ink-soft hover:text-ink hover:bg-cream">
                {copied ? "✓ Copied" : "Copy"}
              </button>
            </div>
          </div>
          <label className="block">
            <span className="text-xs font-bold text-slate">Edit anything you like. Copy, PDF and Word use your edited version.</span>
            <AutoGrowTextarea
              value={letter}
              onChange={setLetter}
              className="mt-1 w-full border-2 border-rule rounded-xl px-3 py-2.5 text-sm leading-relaxed bg-white focus:outline-none focus:border-brand-blue resize-none overflow-hidden"
            />
          </label>
        </div>
      )}
      {/* Shown before a letter exists too, so people can see the designs; the buttons wait for a letter. */}
      <LetterDesigns data={data} letter={letter} company={company} plan={plan} />
    </div>
  );
}

// ---------- Resignation letter panel ----------

function ResignationLetterPanel({ data, plan }: { data: ResumeData; plan: Plan }) {
  // Start from the current job on the resume, if there is one.
  const current = data.experience.find((e) => /present|current|now/i.test(e.endDate)) ?? data.experience[0];
  const [employeeName, setEmployeeName] = useState(data.contact.fullName);
  const [companyName, setCompanyName] = useState(current?.company ?? "");
  const [jobTitle, setJobTitle] = useState(current?.role ?? "");
  const [managerName, setManagerName] = useState("");
  const [lastDay, setLastDay] = useState("");
  const [tone, setTone] = useState<"warm" | "neutral" | "brief">("neutral");
  const [letter, setLetter] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function generate() {
    const missing = [
      !employeeName.trim() && "your name",
      !jobTitle.trim() && "your job title",
      !companyName.trim() && "the company",
      !lastDay.trim() && "your last working day",
    ].filter(Boolean) as string[];
    if (missing.length) {
      setError(`Add ${missing.join(", ").replace(/, ([^,]*)$/, " and $1")} first.`);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/resignation-letter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employeeName: employeeName.trim(),
          companyName: companyName.trim(),
          jobTitle: jobTitle.trim(),
          lastDay: formatLastDay(lastDay),
          managerName: managerName.trim() || undefined,
          market: data.customization?.market,
          email: data.contact.email?.trim() || undefined,
          phone: data.contact.phone?.trim() || undefined,
          tone,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) setLetter(body.letter);
      else setError(body.error ?? "Couldn't generate a resignation letter. Try again.");
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  async function copyLetter() {
    try {
      await navigator.clipboard.writeText(letter);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setError("Couldn't copy automatically. Select the letter and copy it by hand.");
    }
  }

  return (
    <div className="max-w-xl space-y-4">
      <Section title="Details">
        <div className="grid sm:grid-cols-2 gap-3">
          <Input label="Your name" value={employeeName} onChange={setEmployeeName} autoComplete="name" />
          <Input label="Job title" value={jobTitle} onChange={setJobTitle} />
          <Input label="Company" value={companyName} onChange={setCompanyName} />
          <Input label="Manager's name (optional)" value={managerName} onChange={setManagerName} placeholder="e.g. Anita Rao" />
          <label className="block">
            <span className="text-sm font-bold text-slate">Last working day</span>
            <input
              type="date"
              value={lastDay}
              onChange={(e) => setLastDay(e.target.value)}
              className="mt-1 w-full border-2 border-rule rounded-xl px-3 min-h-11 text-[15px] bg-white focus:outline-none focus:border-brand-blue"
            />
          </label>
          <label className="block">
            <span className="text-sm font-bold text-slate">Tone</span>
            <select
              value={tone}
              onChange={(e) => setTone(e.target.value as typeof tone)}
              className="mt-1 w-full border-2 border-rule rounded-xl px-3 min-h-11 text-[15px] bg-white focus:outline-none focus:border-brand-blue"
            >
              <option value="neutral">Neutral</option>
              <option value="warm">Warm &amp; appreciative</option>
              <option value="brief">Brief</option>
            </select>
          </label>
        </div>
        <button
          onClick={() => void generate()}
          disabled={loading}
          className="btn-press mt-4 inline-flex items-center min-h-11 px-5 rounded-full bg-brand-blue text-white text-sm font-bold shadow-[0_4px_0_var(--brand-blue-deep)] disabled:opacity-60"
        >
          {loading ? "Writing…" : "✦ Generate resignation letter"}
        </button>
        {error && (
          <p className="text-sm text-red-600 mt-2" role="alert">
            {error}
          </p>
        )}
      </Section>

      {letter && (
        <div className="bg-white border border-rule rounded-xl p-5" aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <p className="text-xs text-ink-soft">Read it through and adjust anything before you send it.</p>
            <div className="flex gap-1">
              <button
                onClick={() => void generate()}
                disabled={loading}
                className="min-h-10 px-3 rounded-lg text-xs font-bold text-brand-blue hover:bg-cream disabled:opacity-60"
              >
                {loading ? "Writing…" : "Write another version"}
              </button>
              <button onClick={() => void copyLetter()} className="min-h-10 px-3 rounded-lg text-xs font-bold text-ink-soft hover:text-ink hover:bg-cream">
                {copied ? "✓ Copied" : "Copy"}
              </button>
            </div>
          </div>
          <p className="whitespace-pre-wrap text-sm leading-relaxed">{letter}</p>
        </div>
      )}
      {/* Shown before a letter exists too, so people can see the designs; the buttons wait for a letter. */}
      <LetterDesigns
        data={data}
        letter={letter}
        company={companyName}
        plan={plan}
        kind="resignation"
        manager={managerName}
        name={employeeName}
        headline={jobTitle}
      />
    </div>
  );
}

/** "2026-11-14" (from the date picker) → "14 November 2026". Anything else is passed through. */
function formatLastDay(value: string): string {
  const m = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return value.trim();
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

// ---------- Live preview ----------

/** Class for a company name: the accent colour when that is on, else the template's quieter colour. */
export function coCls(data: ResumeData, off: string): string {
  return accentCompanyOn(data.customization) ? "text-[var(--company)]" : off;
}

export function ResumePreview({ data: raw, template }: { data: ResumeData; template: string }) {
  // Hidden sections and date style apply to every template the same way.
  const data = applyLayout(raw);
  const accentColor = resolveAccent(data.customization?.accentColor);
  const fontPair = getFontPair(data.customization?.fontChoice);
  const scale = layoutScale(data.customization);
  const shape = photoShape(data.customization);

  const overrideStyle = {
    "--seal": accentColor,
    "--seal-soft": softenHex(accentColor),
    "--seal-deep": darkenHex(accentColor),
    "--company": readableAccent(accentColor),
    "--font-display": fontPair.display,
    "--font-sans": fontPair.body,
  } as React.CSSProperties;

  const sheet = (
    <div
      style={{
        ...overrideStyle,
        // Spacing / "Fit to one page": shrink or grow text and spacing together,
        // keeping the sheet the same width on screen (like the PDF does).
        ...(scale !== 1 ? { zoom: scale, "--sheet-max": `${42 / scale}rem` } : {}),
      } as React.CSSProperties}
      className={shape === "square" ? "[&_img]:!rounded-[3px]" : shape === "rounded" ? "[&_img]:!rounded-xl" : undefined}
    >
      {template === "modern" ? (
        <ModernPreview data={data} />
      ) : template === "bold" ? (
        <BoldPreview data={data} />
      ) : template === "sidebar" ? (
        <SidebarPreview data={data} />
      ) : template === "minimal" ? (
        <MinimalPreview data={data} />
      ) : template === "executive" ? (
        <ExecutivePreview data={data} />
      ) : template === "technical" ? (
        <TechnicalPreview data={data} />
      ) : template === "timeline" ? (
        <TimelinePreview data={data} />
      ) : template === "elegant" ? (
        <ElegantPreview data={data} />
      ) : template === "ribbon" ? (
        <RibbonPreview data={data} />
      ) : template === "split" ? (
        <SplitPreview data={data} />
      ) : template === "scholar" ? (
        <ScholarPreview data={data} />
      ) : template === "fresher" ? (
        <FresherPreview data={data} />
      ) : template === "grid" ? (
        <GridPreview data={data} />
      ) : template === "spotlight" ? (
        <SpotlightPreview data={data} />
      ) : template === "highlights" ? (
        <HighlightsPreview data={data} />
      ) : template === "rail" ? (
        <RailPreview data={data} />
      ) : template === "portrait" ? (
        <PortraitPreview data={data} />
      ) : template === "hairline" ? (
        <HairlinePreview data={data} />
      ) : (
        <ClassicPreview data={data} dense={template === "compact"} />
      )}
    </div>
  );
  return sheet;
}

const contactLine = (data: ResumeData) =>
  contactParts(data.contact)
    .filter(Boolean)
    .join("  •  ");

// Standard + Compact - serif name, understated hairline section rules
function ClassicPreview({ data, dense }: { data: ResumeData; dense: boolean }) {
  const showDividers = data.customization?.showDividers ?? true;
  const indent = data.customization?.indentBullets ?? true;
  const photo = data.customization?.showPhoto ? data.customization?.photoDataUrl : undefined;
  const heading = `text-xs uppercase tracking-wide font-mono text-seal mt-5 mb-1 pb-1 ${showDividers ? "border-b border-rule" : ""}`;

  return (
    <div
      className={`paper-sheet rounded-sm mx-auto max-w-[var(--sheet-max,42rem)] ${dense ? "p-6 text-[13px]" : "p-10"}`}
      style={{ fontFamily: "var(--font-sans)" }}
    >
      <div className="flex items-center gap-4">
        {photo && <img src={photo} alt="" className="w-16 h-16 rounded-full object-cover shrink-0" />}
        <div>
          <h2 className="font-display font-bold text-2xl">{data.contact.fullName || "Your Name"}</h2>
          <p className="text-xs text-ink-soft mt-1">{contactLine(data)}</p>
        </div>
      </div>

      <Ordered c={data.customization}>
      <Sec k="summary">{data.summary && (
        <>
          <h3 className={heading}>Summary</h3>
          <p className="text-sm leading-relaxed"><Rich t={data.summary} /></p>
        </>
      )}</Sec>

      <Sec k="experience">{data.experience.length > 0 && (
        <>
          <h3 className={heading}>Experience</h3>
          {data.experience.map((exp) => (
            <div key={exp.id} className="mt-2">
              <GroupHeading exp={exp} />
              <div className="flex justify-between text-sm">
                <span className="font-medium">
                  {exp.role || "Role"} {exp.company && <>— <span className={coCls(data, "")}>{exp.company}</span></>}
                </span>
                <span className="text-xs text-ink-soft font-mono">
                  {exp.startDate} – {exp.endDate}
                </span>
              </div>
              <EarlierRoles exp={exp} />
              <ul className="mt-1 space-y-0.5">
                {exp.bullets.filter(Boolean).map((b, i) => (
                  <li
                    key={i}
                    className={indent ? "text-sm pl-4 relative before:content-['•'] before:absolute before:left-0 before:text-seal" : "text-sm"}
                  >
                    {!indent && <span className="text-seal">• </span>}
                    <Rich t={b} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </>
      )}</Sec>

      <Sec k="education">{data.education.length > 0 && (
        <>
          <h3 className={heading}>Education</h3>
          {data.education.map((edu) => (
            <div key={edu.id} className="flex justify-between text-sm mt-1">
              <span className="font-medium">
                {edu.degree || "Degree"} {edu.school && `— ${edu.school}`}
              </span>
              <span className="text-xs text-ink-soft font-mono">
                {edu.startDate} – {edu.endDate}
              </span>
            </div>
          ))}
        </>
      )}</Sec>

      <Sec k="skills">{data.skills.length > 0 && (
        <>
          <h3 className={heading}>Skills</h3>
          <SkillsPreview data={data} template="classic" sep=" • " plainClass="text-sm whitespace-pre-line" />
        </>
      )}</Sec>
      <Sec k="projects"><ExtraSectionsPreview data={data} headingClassName={heading} only={["projects"]} /></Sec>
      <Sec k="certifications"><ExtraSectionsPreview data={data} headingClassName={heading} only={["certifications"]} /></Sec>
      <Sec k="achievements"><ExtraSectionsPreview data={data} headingClassName={heading} only={["achievements"]} /></Sec>
      <Sec k="languages"><ExtraSectionsPreview data={data} headingClassName={heading} only={["languages"]} /></Sec>
      <Sec k="custom"><ExtraSectionsPreview data={data} headingClassName={heading} only={["custom"]} /></Sec>
      </Ordered>
    </div>
  );
}

// Modern - sans-serif, colored header band, left-accent section headers, skill chips
function ModernPreview({ data }: { data: ResumeData }) {
  const showDividers = data.customization?.showDividers ?? true;
  const indent = data.customization?.indentBullets ?? true;
  const modernHeading = `text-xs uppercase tracking-wide font-semibold text-seal mt-4 mb-1.5 ${showDividers ? "pl-2 border-l-2 border-seal" : ""}`;

  return (
    <div className="paper-sheet rounded-sm mx-auto max-w-[var(--sheet-max,42rem)] overflow-hidden" style={{ fontFamily: "var(--font-sans)" }}>
      <div className="bg-ink text-paper px-8 py-6 flex items-center gap-4">
        {(data.customization?.showPhoto && data.customization?.photoDataUrl) && (
          <img src={data.customization.photoDataUrl} alt="" className="w-16 h-16 rounded-full object-cover shrink-0 border-2 border-white/30" />
        )}
        <div>
          <h2 className="font-bold text-2xl tracking-tight">{data.contact.fullName || "Your Name"}</h2>
          <p className="text-xs opacity-95 mt-1">{contactLine(data)}</p>
        </div>
      </div>
      <div className="p-8">
        <Ordered c={data.customization}>
        <Sec k="summary">{data.summary && (
          <>
            <h3 className={modernHeading}>Summary</h3>
            <p className="text-sm leading-relaxed mb-4"><Rich t={data.summary} /></p>
          </>
        )}</Sec>

        <Sec k="experience">{data.experience.length > 0 && (
          <>
            <h3 className={modernHeading}>Experience</h3>
            {data.experience.map((exp) => (
              <div key={exp.id} className="mt-3">
                <GroupHeading exp={exp} />
                <div className="flex justify-between text-sm">
                  <span className="font-semibold">{exp.role || "Role"}</span>
                  <span className="text-xs text-ink-soft font-mono">
                    {exp.startDate} – {exp.endDate}
                  </span>
                </div>
                <p className={`text-xs mb-1 ${coCls(data, "text-ink-soft")}`}>{exp.company}</p>
                <EarlierRoles exp={exp} />
                <ul className="space-y-0.5">
                  {exp.bullets.filter(Boolean).map((b, i) => (
                    <li
                      key={i}
                      className={indent ? "text-sm pl-4 relative before:content-['—'] before:absolute before:left-0 before:text-seal" : "text-sm"}
                    >
                      {!indent && <span className="text-seal">— </span>}
                      <Rich t={b} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </>
        )}</Sec>

        <Sec k="education">{data.education.length > 0 && (
          <>
            <h3 className={modernHeading}>Education</h3>
            {data.education.map((edu) => (
              <div key={edu.id} className="flex justify-between text-sm mt-1">
                <span className="font-medium">
                  {edu.degree || "Degree"} {edu.school && `— ${edu.school}`}
                </span>
                <span className="text-xs text-ink-soft font-mono">
                  {edu.startDate} – {edu.endDate}
                </span>
              </div>
            ))}
          </>
        )}</Sec>

        <Sec k="skills">{data.skills.length > 0 && (
          <>
            <h3 className={modernHeading}>Skills</h3>
            <SkillsPreview data={data} template="modern" sep="  ·  " />
          </>
        )}</Sec>
        <Sec k="projects"><ExtraSectionsPreview data={data} headingClassName={modernHeading} only={["projects"]} /></Sec>
        <Sec k="certifications"><ExtraSectionsPreview data={data} headingClassName={modernHeading} only={["certifications"]} /></Sec>
        <Sec k="achievements"><ExtraSectionsPreview data={data} headingClassName={modernHeading} only={["achievements"]} /></Sec>
        <Sec k="languages"><ExtraSectionsPreview data={data} headingClassName={modernHeading} only={["languages"]} /></Sec>
        <Sec k="custom"><ExtraSectionsPreview data={data} headingClassName={modernHeading} only={["custom"]} /></Sec>
        </Ordered>
      </div>
    </div>
  );
}

// Bold - large uppercase name, heavy rule, uppercase blocked section titles
function BoldPreview({ data }: { data: ResumeData }) {
  const showDividers = data.customization?.showDividers ?? true;
  const indent = data.customization?.indentBullets ?? true;
  const photo = data.customization?.showPhoto ? data.customization?.photoDataUrl : undefined;
  const boldHeading = showDividers
    ? "text-sm uppercase tracking-widest font-bold bg-ink text-paper inline-block px-2 py-0.5 mt-6 mb-2"
    : "text-sm uppercase tracking-widest font-bold text-ink mt-6 mb-2";

  return (
    <div className="paper-sheet rounded-sm mx-auto max-w-[var(--sheet-max,42rem)] p-10" style={{ fontFamily: "var(--font-sans)" }}>
      <div className="flex items-center gap-4">
        {photo && <img src={photo} alt="" className="w-20 h-20 rounded-full object-cover shrink-0" />}
        <div>
          <h2 className="font-display font-bold text-4xl uppercase tracking-tight leading-none">
            {data.contact.fullName || "Your Name"}
          </h2>
          <div className="h-1 bg-seal w-16 my-3" />
          <p className="text-xs text-ink-soft">{contactLine(data)}</p>
        </div>
      </div>

      <Ordered c={data.customization}>
      <Sec k="summary">{data.summary && (
        <>
          <h3 className={boldHeading}>Summary</h3>
          <p className="text-sm leading-relaxed"><Rich t={data.summary} /></p>
        </>
      )}</Sec>

      <Sec k="experience">{data.experience.length > 0 && (
        <>
          <h3 className={boldHeading}>Experience</h3>
          {data.experience.map((exp) => (
            <div key={exp.id} className="mt-3">
              <GroupHeading exp={exp} />
              <div className="flex justify-between text-sm">
                <span className="font-bold uppercase tracking-wide">
                  {exp.role || "Role"} <span className={`font-normal normal-case ${coCls(data, "text-ink-soft")}`}>— {exp.company}</span>
                </span>
                <span className="text-xs text-ink-soft font-mono">
                  {exp.startDate} – {exp.endDate}
                </span>
              </div>
              <EarlierRoles exp={exp} />
              <ul className="mt-1 space-y-0.5">
                {exp.bullets.filter(Boolean).map((b, i) => (
                  <li
                    key={i}
                    className={indent ? "text-sm pl-4 relative before:content-['▸'] before:absolute before:left-0 before:text-seal before:font-bold" : "text-sm"}
                  >
                    {!indent && <span className="text-seal font-bold">▸ </span>}
                    <Rich t={b} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </>
      )}</Sec>

      <Sec k="education">{data.education.length > 0 && (
        <>
          <h3 className={boldHeading}>Education</h3>
          {data.education.map((edu) => (
            <div key={edu.id} className="flex justify-between text-sm mt-1">
              <span className="font-bold">
                {edu.degree || "Degree"} <span className="font-normal text-ink-soft">— {edu.school}</span>
              </span>
              <span className="text-xs text-ink-soft font-mono">
                {edu.startDate} – {edu.endDate}
              </span>
            </div>
          ))}
        </>
      )}</Sec>

      <Sec k="skills">{data.skills.length > 0 && (
        <>
          <h3 className={boldHeading}>Skills</h3>
          <SkillsPreview data={data} template="bold" sep="  /  " plainClass="text-sm font-medium whitespace-pre-line" />
        </>
      )}</Sec>
      <Sec k="projects"><ExtraSectionsPreview data={data} headingClassName={boldHeading} only={["projects"]} /></Sec>
      <Sec k="certifications"><ExtraSectionsPreview data={data} headingClassName={boldHeading} only={["certifications"]} /></Sec>
      <Sec k="achievements"><ExtraSectionsPreview data={data} headingClassName={boldHeading} only={["achievements"]} /></Sec>
      <Sec k="languages"><ExtraSectionsPreview data={data} headingClassName={boldHeading} only={["languages"]} /></Sec>
      <Sec k="custom"><ExtraSectionsPreview data={data} headingClassName={boldHeading} only={["custom"]} /></Sec>
      </Ordered>
    </div>
  );
}

// Sidebar - two-column, contact/skills in a colored side rail
function SidebarPreview({ data }: { data: ResumeData }) {
  const showDividers = data.customization?.showDividers ?? true;
  const indent = data.customization?.indentBullets ?? true;
  const photo = data.customization?.showPhoto ? data.customization?.photoDataUrl : undefined;
  const sideDivider = showDividers ? "border-t border-white/20 pt-4" : "";

  return (
    <div className="paper-sheet rounded-sm mx-auto max-w-[var(--sheet-max,42rem)] overflow-hidden grid grid-cols-[1fr_2fr]" style={{ fontFamily: "var(--font-sans)" }}>
      <div className="bg-seal text-white p-6">
        {photo && (
          <img src={photo} alt="" className="w-20 h-20 rounded-full object-cover mb-4 border-2 border-white/40" />
        )}
        <h2 className="font-display font-bold text-xl leading-tight mb-4">{data.contact.fullName || "Your Name"}</h2>
        <div className="space-y-1 text-xs opacity-90 mb-6">
          {contactParts(data.contact)
            .filter(Boolean)
            .map((line, i) => (
              <p key={i} className="break-words">{line}</p>
            ))}
        </div>
        <Ordered c={data.customization}>
        <Sec k="skills">{data.skills.length > 0 && (
          <div className={`mt-6 ${sideDivider}`}>
            <h3 className="text-[10px] uppercase tracking-widest font-bold mb-2 opacity-95">Skills</h3>
            <div className="flex flex-wrap gap-1">
              {data.skills.map((s) => (
                <span key={s} className="text-[10px] bg-white/15 rounded-sm px-1.5 py-0.5">{s}</span>
              ))}
            </div>
          </div>
        )}</Sec>
        <Sec k="education">{data.education.length > 0 && (
          <div className={`mt-6 ${sideDivider}`}>
            <h3 className="text-[10px] uppercase tracking-widest font-bold mb-2 opacity-95">Education</h3>
            {data.education.map((edu) => (
              <div key={edu.id} className="text-xs mb-2">
                <p className="font-semibold">{edu.degree}</p>
                <p className="opacity-95">{edu.school}</p>
                <p className="opacity-90 text-[10px]">{edu.startDate} – {edu.endDate}</p>
              </div>
            ))}
          </div>
        )}</Sec>
        </Ordered>
      </div>
      <div className="p-6">
        <Ordered c={data.customization}>
        <Sec k="summary">{data.summary && (
          <>
            <h3 className="text-xs uppercase tracking-wide text-seal font-semibold mb-1.5">Summary</h3>
            <p className="text-sm leading-relaxed mb-4"><Rich t={data.summary} /></p>
          </>
        )}</Sec>
        <Sec k="experience">{data.experience.length > 0 && (
          <>
            <h3 className="text-xs uppercase tracking-wide text-seal font-semibold mb-1.5">Experience</h3>
            {data.experience.map((exp) => (
              <div key={exp.id} className="mt-3">
                <GroupHeading exp={exp} />
                <div className="flex justify-between text-sm">
                  <span className="font-semibold">{exp.role || "Role"}</span>
                  <span className="text-xs text-ink-soft font-mono">{exp.startDate} – {exp.endDate}</span>
                </div>
                <p className={`text-xs mb-1 ${coCls(data, "text-ink-soft")}`}>{exp.company}</p>
                <EarlierRoles exp={exp} />
                <ul className="space-y-0.5">
                  {exp.bullets.filter(Boolean).map((b, i) => (
                    <li
                      key={i}
                      className={indent ? "text-sm pl-3 relative before:content-['•'] before:absolute before:left-0 before:text-seal" : "text-sm"}
                    >
                      {!indent && <span className="text-seal">• </span>}
                      <Rich t={b} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </>
        )}</Sec>
        <Sec k="projects"><ExtraSectionsPreview data={data} headingClassName="text-xs uppercase tracking-wide text-seal font-semibold mt-4 mb-1.5" only={["projects"]} /></Sec>
        <Sec k="certifications"><ExtraSectionsPreview data={data} headingClassName="text-xs uppercase tracking-wide text-seal font-semibold mt-4 mb-1.5" only={["certifications"]} /></Sec>
        <Sec k="achievements"><ExtraSectionsPreview data={data} headingClassName="text-xs uppercase tracking-wide text-seal font-semibold mt-4 mb-1.5" only={["achievements"]} /></Sec>
        <Sec k="languages"><ExtraSectionsPreview data={data} headingClassName="text-xs uppercase tracking-wide text-seal font-semibold mt-4 mb-1.5" only={["languages"]} /></Sec>
        <Sec k="custom"><ExtraSectionsPreview data={data} headingClassName="text-xs uppercase tracking-wide text-seal font-semibold mt-4 mb-1.5" only={["custom"]} /></Sec>
        </Ordered>
      </div>
    </div>
  );
}

// Minimal - zero color, maximum ATS-parser safety, pure typographic hierarchy
function MinimalPreview({ data }: { data: ResumeData }) {
  const showDividers = data.customization?.showDividers ?? true;
  const indent = data.customization?.indentBullets ?? true;
  const minimalHeading = `text-xs font-bold uppercase mt-5 mb-1 ${showDividers ? "border-b border-black pb-0.5" : ""}`;

  return (
    <div className="paper-sheet rounded-sm mx-auto max-w-[var(--sheet-max,42rem)] p-10 text-black" style={{ fontFamily: "Arial, Helvetica, sans-serif" }}>
      <div className="flex items-center gap-4 mb-1">
        {(data.customization?.showPhoto && data.customization?.photoDataUrl) && (
          <img src={data.customization.photoDataUrl} alt="" className="w-14 h-14 rounded-full object-cover shrink-0 grayscale" />
        )}
        <div>
          <h2 className="text-2xl font-bold">{data.contact.fullName || "Your Name"}</h2>
          <p className="text-xs mt-1">{contactLine(data)}</p>
        </div>
      </div>

      <Ordered c={data.customization}>
      <Sec k="summary">{data.summary && (
        <>
          <h3 className={minimalHeading}>Summary</h3>
          <p className="text-sm leading-relaxed"><Rich t={data.summary} /></p>
        </>
      )}</Sec>
      <Sec k="experience">{data.experience.length > 0 && (
        <>
          <h3 className={minimalHeading}>Experience</h3>
          {data.experience.map((exp) => (
            <div key={exp.id} className="mt-2">
              <GroupHeading exp={exp} />
              <p className="text-sm font-bold">{exp.role || "Role"}, <span className={coCls(data, "")}>{exp.company}</span></p>
              <p className="text-xs">{exp.startDate} - {exp.endDate}</p>
              <EarlierRoles exp={exp} />
              <ul className="mt-1">
                {exp.bullets.filter(Boolean).map((b, i) => (
                  <li key={i} className={indent ? "text-sm pl-3" : "text-sm"}>- <Rich t={b} /></li>
                ))}
              </ul>
            </div>
          ))}
        </>
      )}</Sec>
      <Sec k="education">{data.education.length > 0 && (
        <>
          <h3 className={minimalHeading}>Education</h3>
          {data.education.map((edu) => (
            <p key={edu.id} className="text-sm">{edu.degree}, {edu.school} ({edu.startDate} - {edu.endDate})</p>
          ))}
        </>
      )}</Sec>
      <Sec k="skills">{data.skills.length > 0 && (
        <>
          <h3 className={minimalHeading}>Skills</h3>
          <SkillsPreview data={data} template="minimal" sep=", " plainClass="text-sm whitespace-pre-line" />
        </>
      )}</Sec>
      <Sec k="projects"><ExtraSectionsPreview data={data} headingClassName={minimalHeading} only={["projects"]} /></Sec>
      <Sec k="certifications"><ExtraSectionsPreview data={data} headingClassName={minimalHeading} only={["certifications"]} /></Sec>
      <Sec k="achievements"><ExtraSectionsPreview data={data} headingClassName={minimalHeading} only={["achievements"]} /></Sec>
      <Sec k="languages"><ExtraSectionsPreview data={data} headingClassName={minimalHeading} only={["languages"]} /></Sec>
      <Sec k="custom"><ExtraSectionsPreview data={data} headingClassName={minimalHeading} only={["custom"]} /></Sec>
      </Ordered>
    </div>
  );
}

// Executive - large refined serif name, generous whitespace, thin accent rule
function ExecutivePreview({ data }: { data: ResumeData }) {
  const showDividers = data.customization?.showDividers ?? true;
  const indent = data.customization?.indentBullets ?? true;
  const photo = data.customization?.showPhoto ? data.customization?.photoDataUrl : undefined;

  return (
    <div className="paper-sheet rounded-sm mx-auto max-w-[var(--sheet-max,42rem)] p-12" style={{ fontFamily: "var(--font-sans)" }}>
      {photo && (
        <img src={photo} alt="" className="w-20 h-20 rounded-full object-cover mx-auto mb-3" />
      )}
      <h2 className="font-display text-3xl text-center mb-1">{data.contact.fullName || "Your Name"}</h2>
      {showDividers && <div className="h-px bg-seal w-24 mx-auto my-3" />}
      <p className="text-xs text-ink-soft text-center mb-8">{contactLine(data)}</p>

      <Ordered c={data.customization}>
      <Sec k="summary">{data.summary && <p className="text-sm text-center leading-relaxed mb-8 italic text-ink-soft"><Rich t={data.summary} /></p>}</Sec>

      <Sec k="experience">{data.experience.length > 0 && (
        <>
          <h3 className="text-xs uppercase tracking-[0.2em] text-seal text-center mb-4">Experience</h3>
          {data.experience.map((exp) => (
            <div key={exp.id} className="mt-4 text-center">
              <GroupHeading exp={exp} />
              <p className="font-display text-base">{exp.role || "Role"}</p>
              <p className="text-xs text-ink-soft mb-1"><span className={coCls(data, "")}>{exp.company}</span> · {exp.startDate} – {exp.endDate}</p>
              <EarlierRoles exp={exp} />
              <ul className="text-sm max-w-md mx-auto text-left mt-2 space-y-0.5">
                {exp.bullets.filter(Boolean).map((b, i) => (
                  <li
                    key={i}
                    className={indent ? "pl-3 relative before:content-['—'] before:absolute before:left-0 before:text-seal" : ""}
                  >
                    {!indent && <span className="text-seal">— </span>}
                    <Rich t={b} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </>
      )}</Sec>
      <Sec k="education">{data.education.length > 0 && (
        <>
          <h3 className="text-xs uppercase tracking-[0.2em] text-seal text-center mt-8 mb-3">Education</h3>
          {data.education.map((edu) => (
            <p key={edu.id} className="text-sm text-center">{edu.degree} — {edu.school}</p>
          ))}
        </>
      )}</Sec>
      <Sec k="skills">{data.skills.length > 0 && (
        <SkillsPreview data={data} template="executive" sep=" · " plainClass="text-sm text-center mt-8 text-ink-soft whitespace-pre-line" />
      )}</Sec>
      <Sec k="projects"><ExtraSectionsPreview data={data} headingClassName="text-xs uppercase tracking-[0.2em] text-seal text-center mt-8 mb-3" variant="center" only={["projects"]} /></Sec>
      <Sec k="certifications"><ExtraSectionsPreview data={data} headingClassName="text-xs uppercase tracking-[0.2em] text-seal text-center mt-8 mb-3" variant="center" only={["certifications"]} /></Sec>
      <Sec k="achievements"><ExtraSectionsPreview data={data} headingClassName="text-xs uppercase tracking-[0.2em] text-seal text-center mt-8 mb-3" variant="center" only={["achievements"]} /></Sec>
      <Sec k="languages"><ExtraSectionsPreview data={data} headingClassName="text-xs uppercase tracking-[0.2em] text-seal text-center mt-8 mb-3" variant="center" only={["languages"]} /></Sec>
      <Sec k="custom"><ExtraSectionsPreview data={data} headingClassName="text-xs uppercase tracking-[0.2em] text-seal text-center mt-8 mb-3" variant="center" only={["custom"]} /></Sec>
      </Ordered>
    </div>
  );
}

// Technical - monospace accents for engineers, left-aligned dense structure
function TechnicalPreview({ data }: { data: ResumeData }) {
  const showDividers = data.customization?.showDividers ?? true;
  const indent = data.customization?.indentBullets ?? true;
  const photo = data.customization?.showPhoto ? data.customization?.photoDataUrl : undefined;

  return (
    <div className="paper-sheet rounded-sm mx-auto max-w-[var(--sheet-max,42rem)] p-8" style={{ fontFamily: "var(--font-sans)" }}>
      <div className="flex items-center gap-4">
        {photo && <img src={photo} alt="" className="w-14 h-14 rounded-sm object-cover shrink-0" />}
        <div>
          <h2 className="font-mono font-bold text-xl">{data.contact.fullName || "Your Name"}</h2>
          <p className="font-mono text-xs text-seal mt-1">{contactLine(data)}</p>
        </div>
      </div>

      <Ordered c={data.customization}>
      <Sec k="summary">{data.summary && (
        <>
          <h3 className="font-mono text-xs text-ink-soft mt-5 mb-1">{"// summary"}</h3>
          <p className="text-sm leading-relaxed"><Rich t={data.summary} /></p>
        </>
      )}</Sec>
      <Sec k="experience">{data.experience.length > 0 && (
        <>
          <h3 className="font-mono text-xs text-ink-soft mt-5 mb-1">{"// experience"}</h3>
          {data.experience.map((exp) => (
            <div key={exp.id} className={`mt-3 ${showDividers ? "border-l-2 border-seal pl-3" : ""}`}>
              <GroupHeading exp={exp} />
              <p className="font-mono text-sm font-semibold">{exp.role || "role"}<span className="text-seal">()</span> <span className={`font-normal ${coCls(data, "text-ink-soft")}`}>@ {exp.company}</span></p>
              <p className="font-mono text-[10px] text-ink-soft">{exp.startDate} – {exp.endDate}</p>
              <EarlierRoles exp={exp} />
              <ul className="mt-1 space-y-0.5">
                {exp.bullets.filter(Boolean).map((b, i) => (
                  <li
                    key={i}
                    className={indent ? "text-sm pl-3 relative before:content-['>'] before:absolute before:left-0 before:text-seal before:font-mono" : "text-sm"}
                  >
                    {!indent && <span className="text-seal font-mono">&gt; </span>}
                    <Rich t={b} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </>
      )}</Sec>
      <Sec k="education">{data.education.length > 0 && (
        <>
          <h3 className="font-mono text-xs text-ink-soft mt-5 mb-1">{"// education"}</h3>
          {data.education.map((edu) => (
            <p key={edu.id} className="text-sm">{edu.degree} — {edu.school}</p>
          ))}
        </>
      )}</Sec>
      <Sec k="skills">{data.skills.length > 0 && (
        <>
          <h3 className="font-mono text-xs text-ink-soft mt-5 mb-1">{"// stack"}</h3>
          <SkillsPreview data={data} template="technical" sep="  ·  " plainClass="font-mono text-xs whitespace-pre-line" chipClass="font-mono text-xs bg-seal-soft text-seal-deep px-1.5 py-0.5 rounded-sm" />
        </>
      )}</Sec>
      <Sec k="projects"><ExtraSectionsPreview data={data} headingClassName="font-mono text-xs text-ink-soft mt-5 mb-1" variant="code" only={["projects"]} /></Sec>
      <Sec k="certifications"><ExtraSectionsPreview data={data} headingClassName="font-mono text-xs text-ink-soft mt-5 mb-1" variant="code" only={["certifications"]} /></Sec>
      <Sec k="achievements"><ExtraSectionsPreview data={data} headingClassName="font-mono text-xs text-ink-soft mt-5 mb-1" variant="code" only={["achievements"]} /></Sec>
      <Sec k="languages"><ExtraSectionsPreview data={data} headingClassName="font-mono text-xs text-ink-soft mt-5 mb-1" variant="code" only={["languages"]} /></Sec>
      <Sec k="custom"><ExtraSectionsPreview data={data} headingClassName="font-mono text-xs text-ink-soft mt-5 mb-1" variant="code" only={["custom"]} /></Sec>
      </Ordered>
    </div>
  );
}

// Timeline - visual connecting line down the left of experience entries
function TimelinePreview({ data }: { data: ResumeData }) {
  const showDividers = data.customization?.showDividers ?? true;
  const indent = data.customization?.indentBullets ?? true;
  const photo = data.customization?.showPhoto ? data.customization?.photoDataUrl : undefined;

  return (
    <div className="paper-sheet rounded-sm mx-auto max-w-[var(--sheet-max,42rem)] p-10" style={{ fontFamily: "var(--font-sans)" }}>
      <div className="flex items-center gap-4">
        {photo && <img src={photo} alt="" className="w-16 h-16 rounded-full object-cover shrink-0" />}
        <div>
          <h2 className="font-display font-bold text-2xl">{data.contact.fullName || "Your Name"}</h2>
          <p className="text-xs text-ink-soft mt-1">{contactLine(data)}</p>
        </div>
      </div>
      <div className="mb-6" />

      <Ordered c={data.customization}>
      <Sec k="summary">{data.summary && <p className="text-sm leading-relaxed mb-6"><Rich t={data.summary} /></p>}</Sec>

      <Sec k="experience">{data.experience.length > 0 && (
        <>
          <h3 className="text-xs uppercase tracking-wide text-seal font-semibold mb-3">Experience</h3>
          <div className={`relative pl-5 space-y-5 ${showDividers ? "border-l-2 border-rule" : ""}`}>
            {data.experience.map((exp) => (
              <div key={exp.id} className="relative">
                <GroupHeading exp={exp} />
                <span className="absolute -left-[26px] top-1 w-3 h-3 rounded-full bg-seal border-2 border-paper-raised" />
                <div className="flex justify-between text-sm">
                  <span className="font-semibold">{exp.role || "Role"}</span>
                  <span className="text-xs text-ink-soft font-mono">{exp.startDate} – {exp.endDate}</span>
                </div>
                <p className={`text-xs mb-1 ${coCls(data, "text-ink-soft")}`}>{exp.company}</p>
                <EarlierRoles exp={exp} />
                <ul className="space-y-0.5">
                  {exp.bullets.filter(Boolean).map((b, i) => (
                    <li
                      key={i}
                      className={indent ? "text-sm pl-3 relative before:content-['•'] before:absolute before:left-0 before:text-seal" : "text-sm"}
                    >
                      {!indent && <span className="text-seal">• </span>}
                      <Rich t={b} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </>
      )}</Sec>
      <Sec k="education">{data.education.length > 0 && (
        <>
          <h3 className="text-xs uppercase tracking-wide text-seal font-semibold mt-6 mb-2">Education</h3>
          {data.education.map((edu) => (
            <p key={edu.id} className="text-sm">{edu.degree} — {edu.school} <span className="text-ink-soft text-xs">({edu.startDate}–{edu.endDate})</span></p>
          ))}
        </>
      )}</Sec>
      <Sec k="skills">{data.skills.length > 0 && (
        <SkillsPreview data={data} template="timeline" sep=" • " plainClass="text-sm mt-6 text-ink-soft whitespace-pre-line" />
      )}</Sec>
      <Sec k="projects"><ExtraSectionsPreview data={data} headingClassName="text-xs uppercase tracking-wide text-seal font-semibold mt-6 mb-2" only={["projects"]} /></Sec>
      <Sec k="certifications"><ExtraSectionsPreview data={data} headingClassName="text-xs uppercase tracking-wide text-seal font-semibold mt-6 mb-2" only={["certifications"]} /></Sec>
      <Sec k="achievements"><ExtraSectionsPreview data={data} headingClassName="text-xs uppercase tracking-wide text-seal font-semibold mt-6 mb-2" only={["achievements"]} /></Sec>
      <Sec k="languages"><ExtraSectionsPreview data={data} headingClassName="text-xs uppercase tracking-wide text-seal font-semibold mt-6 mb-2" only={["languages"]} /></Sec>
      <Sec k="custom"><ExtraSectionsPreview data={data} headingClassName="text-xs uppercase tracking-wide text-seal font-semibold mt-6 mb-2" only={["custom"]} /></Sec>
      </Ordered>
    </div>
  );
}

// Elegant - thin hairlines, italic role titles, understated color
function ElegantPreview({ data }: { data: ResumeData }) {
  const showDividers = data.customization?.showDividers ?? true;
  const indent = data.customization?.indentBullets ?? true;
  const photo = data.customization?.showPhoto ? data.customization?.photoDataUrl : undefined;

  return (
    <div className="paper-sheet rounded-sm mx-auto max-w-[var(--sheet-max,42rem)] p-10" style={{ fontFamily: "var(--font-sans)" }}>
      <div className="flex items-center gap-4">
        {photo && <img src={photo} alt="" className="w-16 h-16 rounded-full object-cover shrink-0" />}
        <h2 className="font-display text-2xl">{data.contact.fullName || "Your Name"}</h2>
      </div>
      <p className={`text-xs text-ink-soft mt-1 pb-4 ${showDividers ? "border-b border-rule" : ""}`}>{contactLine(data)}</p>

      <Ordered c={data.customization}>
      <Sec k="summary">{data.summary && <p className="text-sm leading-relaxed mt-4 mb-2"><Rich t={data.summary} /></p>}</Sec>

      <Sec k="experience">{data.experience.length > 0 && (
        <>
          <h3 className="text-[11px] uppercase tracking-[0.15em] text-seal mt-6 mb-2">Experience</h3>
          {data.experience.map((exp) => (
            <div key={exp.id} className={`mt-3 pb-3 ${showDividers ? "border-b border-rule/60 last:border-0" : ""}`}>
              <GroupHeading exp={exp} />
              <div className="flex justify-between">
                <span className="text-sm italic">{exp.role || "Role"}, <span className={coCls(data, "")}>{exp.company}</span></span>
                <span className="text-xs text-ink-soft">{exp.startDate} – {exp.endDate}</span>
              </div>
              <EarlierRoles exp={exp} />
              <ul className="mt-1 space-y-0.5">
                {exp.bullets.filter(Boolean).map((b, i) => (
                  <li
                    key={i}
                    className={indent ? "text-sm pl-3 relative before:content-['·'] before:absolute before:left-0 before:text-seal" : "text-sm"}
                  >
                    {!indent && <span className="text-seal">· </span>}
                    <Rich t={b} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </>
      )}</Sec>
      <Sec k="education">{data.education.length > 0 && (
        <>
          <h3 className="text-[11px] uppercase tracking-[0.15em] text-seal mt-6 mb-2">Education</h3>
          {data.education.map((edu) => (
            <p key={edu.id} className="text-sm italic">{edu.degree}, {edu.school}</p>
          ))}
        </>
      )}</Sec>
      <Sec k="skills">{data.skills.length > 0 && (
        <SkillsPreview data={data} template="elegant" sep="  ·  " plainClass="text-sm mt-6 text-ink-soft whitespace-pre-line" />
      )}</Sec>
      <Sec k="projects"><ExtraSectionsPreview data={data} headingClassName="text-[11px] uppercase tracking-[0.15em] text-seal mt-6 mb-2" only={["projects"]} /></Sec>
      <Sec k="certifications"><ExtraSectionsPreview data={data} headingClassName="text-[11px] uppercase tracking-[0.15em] text-seal mt-6 mb-2" only={["certifications"]} /></Sec>
      <Sec k="achievements"><ExtraSectionsPreview data={data} headingClassName="text-[11px] uppercase tracking-[0.15em] text-seal mt-6 mb-2" only={["achievements"]} /></Sec>
      <Sec k="languages"><ExtraSectionsPreview data={data} headingClassName="text-[11px] uppercase tracking-[0.15em] text-seal mt-6 mb-2" only={["languages"]} /></Sec>
      <Sec k="custom"><ExtraSectionsPreview data={data} headingClassName="text-[11px] uppercase tracking-[0.15em] text-seal mt-6 mb-2" only={["custom"]} /></Sec>
      </Ordered>
    </div>
  );
}

// ---------- Optional sections (Projects, Certifications, Languages, Achievements) ----------
// Shared by every template so a new optional section only has to be added
// once. Each template passes its own heading style so it still looks native.

export type ExtraKey = "projects" | "certifications" | "achievements" | "languages";
/** "custom" is the sections the user named themselves. */
export type ExtraOrCustomKey = ExtraKey | "custom";

export function ExtraSectionsPreview({
  data,
  headingClassName,
  variant,
  only,
}: {
  data: ResumeData;
  headingClassName: string;
  variant?: "center" | "code";
  /** Limit to some optional sections (templates that place them in different columns). */
  only?: ExtraOrCustomKey[];
}) {
  const all = extraSections(data);
  const pick = <K extends ExtraKey>(k: K) => (!only || only.includes(k) ? all[k] : []);
  const custom = !only || only.includes("custom") ? customSections(data) : [];
  const projects = pick("projects");
  const certifications = pick("certifications");
  const languages = pick("languages");
  const achievements = pick("achievements");
  const center = variant === "center";
  const title = (t: string) => (variant === "code" ? `// ${t.toLowerCase()}` : t);
  const align = center ? "text-center" : "";

  return (
    <>
      {projects.length > 0 && (
        <>
          <h3 className={headingClassName}>{title("Projects")}</h3>
          {projects.map((p) => (
            <div key={p.id} className={`mt-2 text-sm ${align}`}>
              <p className="font-medium">
                {p.name}
                {p.link && <span className="text-xs text-ink-soft font-normal"> · {p.link}</span>}
              </p>
              {p.tech?.trim() && <p className="text-xs text-ink-soft">{p.tech.trim()}</p>}
              {p.description && <p className="text-sm text-ink-soft leading-relaxed"><Rich t={p.description} /></p>}
              {projectBullets(p).length > 0 && (
                <ul className={`mt-0.5 space-y-0.5 ${center ? "" : "list-disc pl-4"}`}>
                  {projectBullets(p).map((b, i) => (
                    <li key={i} className="text-sm leading-relaxed">
                      <Rich t={b} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </>
      )}
      {certifications.length > 0 && (
        <>
          <h3 className={headingClassName}>{title("Certifications")}</h3>
          {certifications.map((c) => (
            <p key={c.id} className={`text-sm mt-1 ${align}`}>
              <span className="font-medium">{c.name}</span>
              {c.issuer && <span className="text-ink-soft"> — {c.issuer}</span>}
              {c.date && <span className="text-xs text-ink-soft"> ({c.date})</span>}
            </p>
          ))}
        </>
      )}
      {achievements.length > 0 && (
        <>
          <h3 className={headingClassName}>{title("Achievements")}</h3>
          <ul className={`space-y-0.5 ${align}`}>
            {achievements.map((a, i) => (
              <li key={i} className="text-sm">• <Rich t={a} /></li>
            ))}
          </ul>
        </>
      )}
      {languages.length > 0 && (
        <>
          <h3 className={headingClassName}>{title("Languages")}</h3>
          <p className={`text-sm ${align}`}>{languages.join(" • ")}</p>
        </>
      )}
      {custom.map((s) => (
        <div key={s.id}>
          <h3 className={headingClassName}>{title(s.heading)}</h3>
          {s.items.map((item) => {
            const dates = customItemDates(item);
            return (
              <div key={item.id} className={`mt-2 text-sm ${align}`}>
                <div className={center ? "" : "flex justify-between gap-3"}>
                  <p className="font-medium">{item.title}</p>
                  {dates && <p className="text-xs text-ink-soft shrink-0">{dates}</p>}
                </div>
                {item.subtitle?.trim() && <p className="text-xs text-ink-soft">{item.subtitle.trim()}</p>}
                {item.bullets.length > 0 && (
                  <ul className={`mt-0.5 space-y-0.5 ${center ? "" : "list-disc pl-4"}`}>
                    {item.bullets.map((b, i) => (
                      <li key={i} className="text-sm leading-relaxed">
                        <Rich t={b} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
}

// ---------- Shared small components ----------

function Section({
  title,
  action,
  children,
  id,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  id?: string;
}) {
  return (
    <div id={id} className="scroll-mt-4">
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-brand font-extrabold text-xl tracking-tight text-ink">{title}</h2>
        {action}
      </div>
      {children}
    </div>
  );
}

function AddButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button onClick={onClick} className="inline-flex items-center min-h-10 px-3.5 rounded-full bg-brand-blue-soft text-brand-blue-deep text-sm font-bold hover:bg-brand-blue hover:text-white transition-colors">
      + {label}
    </button>
  );
}

function Input({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: "text" | "email" | "tel" | "url";
  placeholder?: string;
  autoComplete?: string;
}) {
  // URLs are typed without "https://" by most people - a strict type="url"
  // field would reject that, so we only borrow its mobile keyboard.
  const inputMode = type === "url" ? "url" : type === "tel" ? "tel" : type === "email" ? "email" : undefined;
  return (
    <label className="block">
      <span className="text-sm font-bold text-slate">{label}</span>
      <input
        type={type === "url" ? "text" : type}
        inputMode={inputMode}
        value={value}
        placeholder={placeholder}
        autoComplete={autoComplete}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full border-2 border-rule rounded-xl px-3 min-h-11 text-[15px] bg-white placeholder:text-ink-soft/50 focus:outline-none focus:border-brand-blue invalid:border-red-400"
      />
    </label>
  );
}

/** A red note under a start/end pair whose dates don't fit the calendar (e.g. saved before the pickers checked). */
function DateProblem({ start, end, endMayBeFuture = false }: { start: string; end: string; endMayBeFuture?: boolean }) {
  const problem = datePairProblem(start, end, { endMayBeFuture });
  if (!problem) return null;
  return (
    <p role="alert" className="text-sm font-bold text-red-600">
      {problem}
    </p>
  );
}

/** Parses the formats people actually type ("Jan 2022", "January 2022", "01/2022", "2022-01", "2022"). */
function parseMonthYear(value: string): { month: string; year: string } | null {
  const v = value.trim();
  if (!v) return { month: "", year: "" };
  let m = v.match(/^([A-Za-z]{3,9})\.?\s+(\d{4})$/);
  if (m) {
    const idx = MONTHS.findIndex((mo) => mo.toLowerCase() === m![1].slice(0, 3).toLowerCase());
    return idx >= 0 ? { month: MONTHS[idx], year: m[2] } : null;
  }
  m = v.match(/^(\d{1,2})[/-](\d{4})$/);
  if (m && +m[1] >= 1 && +m[1] <= 12) return { month: MONTHS[+m[1] - 1], year: m[2] };
  m = v.match(/^(\d{4})-(\d{1,2})$/);
  if (m && +m[2] >= 1 && +m[2] <= 12) return { month: MONTHS[+m[2] - 1], year: m[1] };
  m = v.match(/^(\d{4})$/);
  if (m) return { month: "", year: m[1] };
  return null;
}

/**
 * Month + year dropdowns that still store a plain, human-readable string
 * ("Jan 2022") so every template, the PDF and the DOCX keep working
 * unchanged. Anything we can't parse (e.g. an old "Summer 2019" entry) is
 * left as editable text rather than silently wiped.
 */
function MonthYearInput({
  label,
  value,
  onChange,
  allowPresent = false,
  min,
  max = "now",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  allowPresent?: boolean;
  /** The start date, for an end date: nothing earlier can be picked. */
  min?: string;
  /** "now": up to this month. "expected": allows a future end, like an expected graduation. */
  max?: "now" | "expected";
}) {
  const isPresent = allowPresent && value.trim().toLowerCase() === "present";
  const parsed = isPresent ? { month: "", year: "" } : parseMonthYear(value);
  const [freeText, setFreeText] = useState(parsed === null);
  const thisYear = new Date().getFullYear();
  // Only dates that make sense on the calendar: nothing before the start
  // date, and nothing after this month unless it's an expected end date.
  const maxN = max === "expected" ? monthNumber(thisYear + EXPECTED_YEARS_AHEAD, 11) : currentMonthNumber();
  const floorN = monthNumber(thisYear - 59, 0);
  const minN = Math.min(Math.max(toMonthNumber(min, "start") ?? floorN, floorN), maxN);
  const inRange = (y: number, mIdx: number) => {
    const n = monthNumber(y, mIdx);
    return n >= minN && n <= maxN;
  };
  const years: string[] = [];
  for (let y = Math.floor(maxN / 12); y >= Math.floor(minN / 12); y--) years.push(String(y));
  // Keep showing a saved year that's now out of range, so it's never silently dropped.
  if (parsed?.year && !years.includes(parsed.year)) years.push(parsed.year);
  const selectCls =
    "border-2 border-rule rounded-xl px-2 min-h-11 text-[15px] bg-white focus:outline-none focus:border-brand-blue disabled:opacity-50";

  if (freeText) {
    return (
      <label className="block">
        <span className="text-sm font-bold text-slate">{label}</span>
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="mt-1 w-full border-2 border-rule rounded-xl px-3 min-h-11 text-[15px] bg-white focus:outline-none focus:border-brand-blue"
        />
        <button type="button" onClick={() => { setFreeText(false); onChange(""); }} className="text-[11px] text-brand-blue hover:underline mt-0.5">
          Use month/year picker
        </button>
      </label>
    );
  }

  const month = parsed?.month ?? "";
  const year = parsed?.year ?? "";
  const emit = (m: string, y: string) => onChange(y ? (m ? `${m} ${y}` : y) : "");
  // Picking a year keeps the month if it fits, otherwise moves it to the nearest month that does.
  const pickYear = (y: string) => {
    if (!y || !month) return emit(month, y);
    const mIdx = MONTHS.indexOf(month);
    const n = monthNumber(+y, mIdx);
    if (n < minN) return emit(MONTHS[minN % 12], y);
    if (n > maxN) return emit(MONTHS[maxN % 12], y);
    emit(month, y);
  };
  const defaultYear = String(Math.min(Math.max(thisYear, Math.floor(minN / 12)), Math.floor(maxN / 12)));
  // Grey out months only for a year that can be picked; an old out-of-range
  // year (saved before these checks) shouldn't lock every month.
  const shownYear = year ? +year : +defaultYear;
  const yearInRange = shownYear >= Math.floor(minN / 12) && shownYear <= Math.floor(maxN / 12);

  return (
    <div>
      <span className="text-sm font-bold text-slate">{label}</span>
      <div className="mt-0.5 flex gap-1.5">
        <select
          aria-label={`${label} month`}
          value={month}
          disabled={isPresent}
          onChange={(e) => emit(e.target.value, year || defaultYear)}
          className={`${selectCls} flex-1 min-w-0`}
        >
          <option value="">Month</option>
          {MONTHS.map((m, i) => (
            <option key={m} value={m} disabled={yearInRange && !inRange(shownYear, i) && m !== month}>
              {m}
            </option>
          ))}
        </select>
        <select
          aria-label={`${label} year`}
          value={year}
          disabled={isPresent}
          onChange={(e) => pickYear(e.target.value)}
          className={`${selectCls} flex-1 min-w-0`}
        >
          <option value="">Year</option>
          {years.map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
      </div>
      {allowPresent && (
        <label className="flex items-center gap-1.5 text-xs text-ink-soft mt-1">
          <input type="checkbox" checked={isPresent} onChange={(e) => onChange(e.target.checked ? "Present" : "")} />
          I currently work here
        </label>
      )}
    </div>
  );
}

/**
 * Comma-separated list input that keeps the raw text while typing - parsing
 * on every keystroke would eat a trailing comma/space and make it
 * impossible to type the next item naturally.
 */
function CommaListInput({
  value,
  onChange,
  placeholder,
  label,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  label?: string;
}) {
  // While focused we show exactly what they typed; otherwise we show the
  // canonical list (so changes from the AI agent or an import still appear).
  const [text, setText] = useState(value.join(", "));
  const [focused, setFocused] = useState(false);
  return (
    <input
      value={focused ? text : value.join(", ")}
      onFocus={() => {
        setText(value.join(", "));
        setFocused(true);
      }}
      onChange={(e) => {
        setText(e.target.value);
        onChange(e.target.value.split(",").map((x) => x.trim()).filter(Boolean));
      }}
      onBlur={() => setFocused(false)}
      placeholder={placeholder}
      aria-label={label}
      className="w-full border-2 border-rule rounded-xl px-3 min-h-11 text-[15px] bg-white placeholder:text-ink-soft/50 focus:outline-none focus:border-brand-blue"
    />
  );
}

/** One item per line - for achievements, where items often contain commas. */
function LineListInput({
  value,
  onChange,
  placeholder,
  label,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  label?: string;
}) {
  const [text, setText] = useState(value.join("\n"));
  const [focused, setFocused] = useState(false);
  return (
    <textarea
      value={focused ? text : value.join("\n")}
      rows={3}
      onFocus={() => {
        setText(value.join("\n"));
        setFocused(true);
      }}
      onBlur={() => setFocused(false)}
      onChange={(e) => {
        setText(e.target.value);
        onChange(e.target.value.split("\n").map((x) => x.trim()).filter(Boolean));
      }}
      placeholder={placeholder}
      aria-label={label}
      className="w-full border-2 border-rule rounded-xl px-3 py-2.5 text-[15px] bg-white placeholder:text-ink-soft/50 focus:outline-none focus:border-brand-blue"
    />
  );
}
