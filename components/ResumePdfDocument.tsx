import { Ordered, Sec } from "@/components/templates/Ordered";
import { applyLayout, layoutScale, pageSize, photoShape } from "@/lib/layout";
import { transformPdf } from "@/lib/render-transform";
import type { ReactElement } from "react";
import type { DocumentProps } from "@react-pdf/renderer";
import { Document, Page, Text, View, StyleSheet, Image } from "@react-pdf/renderer";
import type { Style } from "@react-pdf/types";
import { customItemDates, customSections, extraSections, type ResumeData } from "@/lib/types";
import { pdfFonts } from "@/lib/pdf-fonts";
import { resolveAccent, darkenHex, softenHex, readableAccent, accentCompanyOn } from "@/lib/customization";
import { RibbonPdf, SplitPdf, ScholarPdf, FresherPdf, GridPdf, SpotlightPdf, HighlightsPdf, RailPdf, PortraitPdf, HairlinePdf } from "@/components/templates/NewPdfs";
import { contactParts } from "@/lib/contact";
import { SkillsPdf } from "@/components/templates/SkillsPdf";
import { projectBullets } from "@/lib/resume-sections";
import { EarlierRolesPdf } from "@/components/templates/EarlierRolesPdf";
import { GroupHeadingPdf } from "@/components/templates/GroupHeadingPdf";
import { safePhotoDataUrl } from "@/lib/safe-photo";

const INK = "#1b2a4a";
const MUTED = "#5b6472";
const PAPER = "#faf7f0";

/** Style that puts a company name in the accent colour, or nothing when that is switched off. */
function coStyle(resume: ResumeData): { color?: string } {
  return accentCompanyOn(resume.customization) ? { color: readableAccent(resolveAccent(resume.customization?.accentColor)) } : {};
}

function contactLine(resume: ResumeData): string {
  return contactParts(resume.contact)
    .join("  •  ");
}

function layoutFlags(resume: ResumeData) {
  return {
    showDividers: resume.customization?.showDividers ?? true,
    indent: resume.customization?.indentBullets ?? true,
    photo: resume.customization?.showPhoto ? safePhotoDataUrl(resume.customization?.photoDataUrl) : undefined,
  };
}

/**
 * The downloadable PDF. Builds the chosen template from the resume (with
 * hidden sections and the date style applied), then applies the Design
 * panel's page size, spacing, photo shape and bold / italic / underline.
 */
export const LETTR_PDF_FOOTER = "Made with Lettr · free resume builder";

export function ResumePdfDocument({
  resume,
  template = "classic",
  footer = false,
}: {
  resume: ResumeData;
  template?: string;
  /** Free plan, after the first clean PDF: a small "Made with Lettr" line. */
  footer?: boolean;
}) {
  const c = resume.customization;
  return transformPdf(<TemplatePdf resume={applyLayout(resume)} template={template} />, {
    scale: layoutScale(c),
    pageSize: pageSize(c),
    photoShape: photoShape(c),
    footer: footer ? LETTR_PDF_FOOTER : undefined,
  }) as ReactElement<DocumentProps>;
}

function TemplatePdf({ resume, template }: { resume: ResumeData; template: string }) {
  const seal = resolveAccent(resume.customization?.accentColor);
  const sealSoft = softenHex(seal);
  const sealDeep = darkenHex(seal);

  switch (template) {
    case "modern":
      return <ModernPdf resume={resume} seal={seal} sealSoft={sealSoft} />;
    case "bold":
      return <BoldPdf resume={resume} seal={seal} />;
    case "sidebar":
      return <SidebarPdf resume={resume} seal={seal} />;
    case "minimal":
      return <MinimalPdf resume={resume} />;
    case "executive":
      return <ExecutivePdf resume={resume} seal={seal} />;
    case "technical":
      return <TechnicalPdf resume={resume} seal={seal} sealSoft={sealSoft} sealDeep={sealDeep} />;
    case "timeline":
      return <TimelinePdf resume={resume} seal={seal} />;
    case "elegant":
      return <ElegantPdf resume={resume} seal={seal} />;
    case "ribbon":
      return <RibbonPdf resume={resume} seal={seal} sealSoft={sealSoft} />;
    case "split":
      return <SplitPdf resume={resume} seal={seal} sealSoft={sealSoft} />;
    case "scholar":
      return <ScholarPdf resume={resume} seal={seal} sealSoft={sealSoft} />;
    case "fresher":
      return <FresherPdf resume={resume} seal={seal} sealSoft={sealSoft} />;
    case "grid":
      return <GridPdf resume={resume} seal={seal} sealSoft={sealSoft} />;
    case "spotlight":
      return <SpotlightPdf resume={resume} seal={seal} sealSoft={sealSoft} />;
    case "highlights":
      return <HighlightsPdf resume={resume} seal={seal} sealSoft={sealSoft} />;
    case "rail":
      return <RailPdf resume={resume} seal={seal} sealSoft={sealSoft} />;
    case "portrait":
      return <PortraitPdf resume={resume} seal={seal} sealSoft={sealSoft} />;
    case "hairline":
      return <HairlinePdf resume={resume} seal={seal} sealSoft={sealSoft} />;
    default:
      return <ClassicPdf resume={resume} seal={seal} dense={template === "compact"} />;
  }
}

// ---------- Standard / Compact ----------

function ClassicPdf({ resume, seal, dense }: { resume: ResumeData; seal: string; dense: boolean }) {
  const f = pdfFonts(resume);
  const { showDividers, indent, photo } = layoutFlags(resume);
  const s = StyleSheet.create({
    page: { padding: dense ? 28 : 36, fontSize: dense ? 9 : 10, fontFamily: f.body },
    headerRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    photo: { width: 56, height: 56, borderRadius: 28 },
    name: { fontFamily: f.display, fontSize: 20, fontWeight: 700, marginBottom: 2, color: INK },
    contactLine: { fontSize: 9, color: MUTED, marginBottom: 12 },
    sectionTitle: {
      fontSize: 11, fontWeight: 700, marginTop: 12, marginBottom: 4,
      ...(showDividers ? { borderBottom: `1 solid ${INK}` } : {}),
      paddingBottom: 2, textTransform: "uppercase", color: seal,
    },
    summary: { marginBottom: 4, lineHeight: 1.4 },
    entryHeader: { flexDirection: "row", justifyContent: "space-between", marginTop: 6 },
    entryTitle: { fontSize: 10.5, fontWeight: 700 },
    entryMeta: { fontSize: 9, color: MUTED },
    bullet: { marginLeft: indent ? 10 : 0, marginTop: 2, lineHeight: 1.35 },
  });
  return (
    <Document>
      <Page size="LETTER" style={s.page}>
        <View style={s.headerRow}>
          {photo && <Image src={photo} style={s.photo} />}
          <View>
            <Text style={s.name}>{resume.contact.fullName || "Your Name"}</Text>
            <Text style={s.contactLine}>{contactLine(resume)}</Text>
          </View>
        </View>
        <Ordered c={resume.customization}>
        <Sec k="summary">{resume.summary ? (<><Text style={s.sectionTitle}>Summary</Text><Text style={s.summary}>{resume.summary}</Text></>) : null}</Sec>
        <Sec k="experience">{resume.experience.length > 0 && (
          <>
            <Text style={s.sectionTitle}>Experience</Text>
            {resume.experience.map((exp) => (
              <View key={exp.id} wrap={false}>
                <GroupHeadingPdf exp={exp} />
                <View style={s.entryHeader}>
                  <Text style={s.entryTitle}>{exp.role} — <Text style={coStyle(resume)}>{exp.company}</Text></Text>
                  <Text style={s.entryMeta}>{exp.startDate} – {exp.endDate}</Text>
                </View>
                <EarlierRolesPdf exp={exp} />
                {exp.bullets.map((b, i) => <Text key={i} style={s.bullet}>• {b}</Text>)}
              </View>
            ))}
          </>
        )}</Sec>
        <Sec k="education">{resume.education.length > 0 && (
          <>
            <Text style={s.sectionTitle}>Education</Text>
            {resume.education.map((edu) => (
              <View key={edu.id} style={s.entryHeader}>
                <Text style={s.entryTitle}>{edu.degree} — {edu.school}</Text>
                <Text style={s.entryMeta}>{edu.startDate} – {edu.endDate}</Text>
              </View>
            ))}
          </>
        )}</Sec>
        <Sec k="skills">{resume.skills.length > 0 && (<><Text style={s.sectionTitle}>Skills</Text><SkillsPdf resume={resume} template="classic" sep=" • " /></>)}</Sec>
        <Sec k="projects"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["projects"]} /></Sec>
        <Sec k="certifications"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["certifications"]} /></Sec>
        <Sec k="achievements"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["achievements"]} /></Sec>
        <Sec k="languages"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["languages"]} /></Sec>
        <Sec k="custom"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["custom"]} /></Sec>
        </Ordered>
      </Page>
    </Document>
  );
}

// ---------- Modern ----------

function ModernPdf({ resume, seal, sealSoft }: { resume: ResumeData; seal: string; sealSoft: string }) {
  const f = pdfFonts(resume);
  const { showDividers, indent, photo } = layoutFlags(resume);
  const s = StyleSheet.create({
    page: { fontSize: 10, fontFamily: f.body },
    header: { backgroundColor: INK, color: PAPER, padding: 24, flexDirection: "row", alignItems: "center", gap: 14 },
    photo: { width: 56, height: 56, borderRadius: 28 },
    name: { fontFamily: f.display, fontSize: 20, fontWeight: 700 },
    contactLine: { fontSize: 9, marginTop: 4, opacity: 0.95 },
    body: { padding: 24 },
    sectionTitle: {
      fontSize: 10, fontWeight: 700, marginTop: 10, marginBottom: 5, textTransform: "uppercase",
      color: seal, ...(showDividers ? { borderLeft: `2 solid ${seal}`, paddingLeft: 6 } : {}),
    },
    entryHeader: { flexDirection: "row", justifyContent: "space-between", marginTop: 6 },
    entryTitle: { fontSize: 10.5, fontWeight: 700 },
    entryCompany: { fontSize: 9, color: MUTED, marginBottom: 2 },
    entryMeta: { fontSize: 9, color: MUTED },
    bullet: { marginLeft: indent ? 10 : 0, marginTop: 2, lineHeight: 1.35 },
    chipsRow: { flexDirection: "row", flexWrap: "wrap", marginTop: 2 },
    chip: { fontSize: 8.5, backgroundColor: sealSoft, color: seal, paddingVertical: 2, paddingHorizontal: 6, borderRadius: 8, marginRight: 4, marginBottom: 4 },
  });
  return (
    <Document>
      <Page size="LETTER" style={s.page}>
        <View style={s.header}>
          {photo && <Image src={photo} style={s.photo} />}
          <View>
            <Text style={s.name}>{resume.contact.fullName || "Your Name"}</Text>
            <Text style={s.contactLine}>{contactLine(resume)}</Text>
          </View>
        </View>
        <View style={s.body}>
          <Ordered c={resume.customization}>
          <Sec k="summary">{resume.summary ? (<><Text style={s.sectionTitle}>Summary</Text><Text>{resume.summary}</Text></>) : null}</Sec>
          <Sec k="experience">{resume.experience.length > 0 && (
            <>
              <Text style={s.sectionTitle}>Experience</Text>
              {resume.experience.map((exp) => (
                <View key={exp.id} wrap={false}>
                  <GroupHeadingPdf exp={exp} />
                  <View style={s.entryHeader}>
                    <Text style={s.entryTitle}>{exp.role}</Text>
                    <Text style={s.entryMeta}>{exp.startDate} – {exp.endDate}</Text>
                  </View>
                  <Text style={[s.entryCompany, coStyle(resume)]}>{exp.company}</Text>
                  <EarlierRolesPdf exp={exp} />
                  {exp.bullets.map((b, i) => <Text key={i} style={s.bullet}>— {b}</Text>)}
                </View>
              ))}
            </>
          )}</Sec>
          <Sec k="education">{resume.education.length > 0 && (
            <>
              <Text style={s.sectionTitle}>Education</Text>
              {resume.education.map((edu) => (
                <View key={edu.id} style={s.entryHeader}>
                  <Text style={s.entryTitle}>{edu.degree} — {edu.school}</Text>
                  <Text style={s.entryMeta}>{edu.startDate} – {edu.endDate}</Text>
                </View>
              ))}
            </>
          )}</Sec>
          <Sec k="skills">{resume.skills.length > 0 && (
            <>
              <Text style={s.sectionTitle}>Skills</Text>
              <SkillsPdf resume={resume} template="modern" sep="  ·  " rowStyle={s.chipsRow} chipStyle={s.chip} />
            </>
          )}</Sec>
          <Sec k="projects"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["projects"]} /></Sec>
          <Sec k="certifications"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["certifications"]} /></Sec>
          <Sec k="achievements"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["achievements"]} /></Sec>
          <Sec k="languages"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["languages"]} /></Sec>
          <Sec k="custom"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["custom"]} /></Sec>
          </Ordered>
        </View>
      </Page>
    </Document>
  );
}

// ---------- Bold ----------

function BoldPdf({ resume, seal }: { resume: ResumeData; seal: string }) {
  const f = pdfFonts(resume);
  const { showDividers, indent, photo } = layoutFlags(resume);
  const s = StyleSheet.create({
    page: { padding: 36, fontSize: 10, fontFamily: f.body },
    headerRow: { flexDirection: "row", alignItems: "center", gap: 14 },
    photo: { width: 64, height: 64, borderRadius: 32 },
    name: { fontFamily: f.display, fontSize: 26, fontWeight: 700, textTransform: "uppercase", color: INK },
    rule: { height: 3, backgroundColor: seal, width: 60, marginTop: 6, marginBottom: 6 },
    contactLine: { fontSize: 9, color: MUTED, marginBottom: 8 },
    sectionTitle: showDividers
      ? {
          fontSize: 10, fontWeight: 700, marginTop: 12, marginBottom: 6, textTransform: "uppercase",
          color: PAPER, backgroundColor: INK, alignSelf: "flex-start", paddingVertical: 3, paddingHorizontal: 6,
        }
      : { fontSize: 10, fontWeight: 700, marginTop: 12, marginBottom: 6, textTransform: "uppercase", color: INK },
    entryHeader: { flexDirection: "row", justifyContent: "space-between", marginTop: 6 },
    entryTitle: { fontSize: 10.5, fontWeight: 700, textTransform: "uppercase" },
    entryMeta: { fontSize: 9, color: MUTED },
    bullet: { marginLeft: indent ? 10 : 0, marginTop: 2, lineHeight: 1.35 },
  });
  return (
    <Document>
      <Page size="LETTER" style={s.page}>
        <View style={s.headerRow}>
          {photo && <Image src={photo} style={s.photo} />}
          <View>
            <Text style={s.name}>{resume.contact.fullName || "Your Name"}</Text>
            <View style={s.rule} />
            <Text style={s.contactLine}>{contactLine(resume)}</Text>
          </View>
        </View>
        <Ordered c={resume.customization}>
        <Sec k="summary">{resume.summary ? (<><Text style={s.sectionTitle}>Summary</Text><Text>{resume.summary}</Text></>) : null}</Sec>
        <Sec k="experience">{resume.experience.length > 0 && (
          <>
            <Text style={s.sectionTitle}>Experience</Text>
            {resume.experience.map((exp) => (
              <View key={exp.id} wrap={false}>
                <GroupHeadingPdf exp={exp} />
                <View style={s.entryHeader}>
                  <Text style={s.entryTitle}>{exp.role} — <Text style={coStyle(resume)}>{exp.company}</Text></Text>
                  <Text style={s.entryMeta}>{exp.startDate} – {exp.endDate}</Text>
                </View>
                {/* "›", not "▸": none of the PDF fonts has ▸, so it printed as a stray squiggle. */}
                <EarlierRolesPdf exp={exp} />
                {exp.bullets.map((b, i) => (
                  <Text key={i} style={s.bullet}>
                    <Text style={{ color: seal, fontWeight: 700 }}>›</Text> {b}
                  </Text>
                ))}
              </View>
            ))}
          </>
        )}</Sec>
        <Sec k="education">{resume.education.length > 0 && (
          <>
            <Text style={s.sectionTitle}>Education</Text>
            {resume.education.map((edu) => (
              <View key={edu.id} style={s.entryHeader}>
                <Text style={s.entryTitle}>{edu.degree} — {edu.school}</Text>
                <Text style={s.entryMeta}>{edu.startDate} – {edu.endDate}</Text>
              </View>
            ))}
          </>
        )}</Sec>
        <Sec k="skills">{resume.skills.length > 0 && (<><Text style={s.sectionTitle}>Skills</Text><SkillsPdf resume={resume} template="bold" sep="  /  " plainStyle={{ fontWeight: 700 }} /></>)}</Sec>
        <Sec k="projects"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["projects"]} /></Sec>
        <Sec k="certifications"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["certifications"]} /></Sec>
        <Sec k="achievements"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["achievements"]} /></Sec>
        <Sec k="languages"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["languages"]} /></Sec>
        <Sec k="custom"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["custom"]} /></Sec>
        </Ordered>
      </Page>
    </Document>
  );
}

// ---------- Sidebar ----------

function SidebarPdf({ resume, seal }: { resume: ResumeData; seal: string }) {
  const f = pdfFonts(resume);
  const { showDividers, indent, photo } = layoutFlags(resume);
  const s = StyleSheet.create({
    page: { fontSize: 10, fontFamily: f.body, flexDirection: "row" },
    sidebar: { width: "34%", backgroundColor: seal, color: "#ffffff", padding: 18 },
    main: { width: "66%", padding: 20 },
    photo: { width: 64, height: 64, borderRadius: 32, marginBottom: 10 },
    name: { fontFamily: f.display, fontSize: 16, fontWeight: 700, marginBottom: 8 },
    contactLine: { fontSize: 8.5, marginBottom: 3, opacity: 0.95 },
    sideSection: showDividers ? { marginTop: 14, borderTop: "1 solid rgba(255,255,255,0.3)", paddingTop: 10 } : { marginTop: 14 },
    sideHeading: { fontSize: 8, fontWeight: 700, textTransform: "uppercase", marginBottom: 5, opacity: 0.95 },
    sideSkill: { fontSize: 8.5, backgroundColor: "rgba(255,255,255,0.18)", padding: 3, borderRadius: 3, marginBottom: 3 },
    eduName: { fontSize: 8.5, fontWeight: 700 },
    eduSchool: { fontSize: 8, opacity: 0.95, marginBottom: 6 },
    sectionTitle: { fontSize: 10, fontWeight: 700, textTransform: "uppercase", color: seal, marginTop: 10, marginBottom: 5 },
    entryHeader: { flexDirection: "row", justifyContent: "space-between", marginTop: 6 },
    entryTitle: { fontSize: 10, fontWeight: 700 },
    entryMeta: { fontSize: 8.5, color: MUTED },
    entryCompany: { fontSize: 8.5, color: MUTED, marginBottom: 2 },
    bullet: { marginLeft: indent ? 8 : 0, marginTop: 2, fontSize: 9.5, lineHeight: 1.35 },
  });
  return (
    <Document>
      <Page size="LETTER" style={s.page}>
        <View style={s.sidebar}>
          {photo && <Image src={photo} style={s.photo} />}
          <Text style={s.name}>{resume.contact.fullName || "Your Name"}</Text>
          {contactParts(resume.contact)
            .filter(Boolean)
            .map((line, i) => <Text key={i} style={s.contactLine}>{line}</Text>)}
          <Ordered c={resume.customization}>
          <Sec k="skills">{resume.skills.length > 0 && (
            <View style={s.sideSection}>
              <Text style={s.sideHeading}>Skills</Text>
              {resume.skills.map((skill) => <Text key={skill} style={s.sideSkill}>{skill}</Text>)}
            </View>
          )}</Sec>
          <Sec k="education">{resume.education.length > 0 && (
            <View style={s.sideSection}>
              <Text style={s.sideHeading}>Education</Text>
              {resume.education.map((edu) => (
                <View key={edu.id}>
                  <Text style={s.eduName}>{edu.degree}</Text>
                  <Text style={s.eduSchool}>{edu.school}</Text>
                </View>
              ))}
            </View>
          )}</Sec>
          </Ordered>
        </View>
        <View style={s.main}>
          <Ordered c={resume.customization}>
          <Sec k="summary">{resume.summary ? (<><Text style={s.sectionTitle}>Summary</Text><Text style={{ fontSize: 9.5, lineHeight: 1.4 }}>{resume.summary}</Text></>) : null}</Sec>
          <Sec k="experience">{resume.experience.length > 0 && (
            <>
              <Text style={s.sectionTitle}>Experience</Text>
              {resume.experience.map((exp) => (
                <View key={exp.id} wrap={false}>
                  <GroupHeadingPdf exp={exp} />
                  <View style={s.entryHeader}>
                    <Text style={s.entryTitle}>{exp.role}</Text>
                    <Text style={s.entryMeta}>{exp.startDate} – {exp.endDate}</Text>
                  </View>
                  <Text style={[s.entryCompany, coStyle(resume)]}>{exp.company}</Text>
                  <EarlierRolesPdf exp={exp} />
                  {exp.bullets.map((b, i) => <Text key={i} style={s.bullet}>• {b}</Text>)}
                </View>
              ))}
            </>
          )}</Sec>
          <Sec k="projects"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["projects"]} /></Sec>
          <Sec k="certifications"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["certifications"]} /></Sec>
          <Sec k="achievements"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["achievements"]} /></Sec>
          <Sec k="languages"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["languages"]} /></Sec>
          <Sec k="custom"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["custom"]} /></Sec>
          </Ordered>
        </View>
      </Page>
    </Document>
  );
}

// ---------- Minimal ----------

function MinimalPdf({ resume }: { resume: ResumeData }) {
  const f = pdfFonts(resume);
  const { showDividers, indent, photo } = layoutFlags(resume);
  const s = StyleSheet.create({
    page: { padding: 36, fontSize: 10, fontFamily: f.body, color: "#000000" },
    headerRow: { flexDirection: "row", alignItems: "center", gap: 10 },
    photo: { width: 44, height: 44, borderRadius: 22 },
    name: { fontFamily: f.display, fontSize: 18, fontWeight: 700 },
    contactLine: { fontSize: 9, marginBottom: 10 },
    sectionTitle: {
      fontSize: 9, fontWeight: 700, textTransform: "uppercase", marginTop: 12, marginBottom: 3,
      ...(showDividers ? { borderBottom: "1 solid #000000", paddingBottom: 1 } : {}),
    },
    entryTitle: { fontSize: 9.5, fontWeight: 700 },
    entryMeta: { fontSize: 9 },
    bullet: { fontSize: 9.5, marginTop: 1, marginLeft: indent ? 8 : 0 },
  });
  return (
    <Document>
      <Page size="LETTER" style={s.page}>
        <View style={s.headerRow}>
          {photo && <Image src={photo} style={s.photo} />}
          <View>
            <Text style={s.name}>{resume.contact.fullName || "Your Name"}</Text>
            <Text style={s.contactLine}>{contactLine(resume)}</Text>
          </View>
        </View>
        <Ordered c={resume.customization}>
        <Sec k="summary">{resume.summary ? (<><Text style={s.sectionTitle}>Summary</Text><Text style={{ fontSize: 9.5, lineHeight: 1.35 }}>{resume.summary}</Text></>) : null}</Sec>
        <Sec k="experience">{resume.experience.length > 0 && (
          <>
            <Text style={s.sectionTitle}>Experience</Text>
            {resume.experience.map((exp) => (
              <View key={exp.id} wrap={false} style={{ marginTop: 4 }}>
                <GroupHeadingPdf exp={exp} />
                <Text style={s.entryTitle}>{exp.role}, <Text style={coStyle(resume)}>{exp.company}</Text></Text>
                <Text style={s.entryMeta}>{exp.startDate} - {exp.endDate}</Text>
                <EarlierRolesPdf exp={exp} />
                {exp.bullets.map((b, i) => <Text key={i} style={s.bullet}>- {b}</Text>)}
              </View>
            ))}
          </>
        )}</Sec>
        <Sec k="education">{resume.education.length > 0 && (
          <>
            <Text style={s.sectionTitle}>Education</Text>
            {resume.education.map((edu) => (
              <Text key={edu.id} style={{ fontSize: 9.5 }}>{edu.degree}, {edu.school} ({edu.startDate} - {edu.endDate})</Text>
            ))}
          </>
        )}</Sec>
        <Sec k="skills">{resume.skills.length > 0 && (<><Text style={s.sectionTitle}>Skills</Text><SkillsPdf resume={resume} template="minimal" sep=", " plainStyle={{ fontSize: 9.5 }} /></>)}</Sec>
        <Sec k="projects"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["projects"]} /></Sec>
        <Sec k="certifications"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["certifications"]} /></Sec>
        <Sec k="achievements"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["achievements"]} /></Sec>
        <Sec k="languages"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["languages"]} /></Sec>
        <Sec k="custom"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["custom"]} /></Sec>
        </Ordered>
      </Page>
    </Document>
  );
}

// ---------- Executive ----------

function ExecutivePdf({ resume, seal }: { resume: ResumeData; seal: string }) {
  const f = pdfFonts(resume);
  const { showDividers, indent, photo } = layoutFlags(resume);
  const s = StyleSheet.create({
    page: { padding: 44, fontSize: 10, fontFamily: f.body, textAlign: "center" },
    photo: { width: 60, height: 60, borderRadius: 30, marginHorizontal: "auto", marginBottom: 10 },
    name: { fontFamily: f.display, fontSize: 22, marginBottom: 4 },
    rule: { height: 1, backgroundColor: seal, width: 80, marginHorizontal: "auto", marginVertical: 8 },
    contactLine: { fontSize: 9, color: MUTED, marginBottom: 16 },
    summary: { fontSize: 9.5, lineHeight: 1.5, marginBottom: 16, marginHorizontal: 40 },
    sectionTitle: { fontSize: 9, textTransform: "uppercase", letterSpacing: 2, color: seal, marginTop: 10, marginBottom: 8 },
    entryTitle: { fontSize: 10.5, fontWeight: 700 },
    entryMeta: { fontSize: 8.5, color: MUTED, marginBottom: 4 },
    bullet: { fontSize: 9.5, textAlign: "left", marginHorizontal: 60, lineHeight: 1.35, marginLeft: indent ? 60 : 40 },
  });
  return (
    <Document>
      <Page size="LETTER" style={s.page}>
        {photo && <Image src={photo} style={s.photo} />}
        <Text style={s.name}>{resume.contact.fullName || "Your Name"}</Text>
        {showDividers && <View style={s.rule} />}
        <Text style={s.contactLine}>{contactLine(resume)}</Text>
        <Ordered c={resume.customization}>
        <Sec k="summary">{resume.summary ? <Text style={s.summary}>{resume.summary}</Text> : null}</Sec>
        <Sec k="experience">{resume.experience.length > 0 && (
          <>
            <Text style={s.sectionTitle}>Experience</Text>
            {resume.experience.map((exp) => (
              <View key={exp.id} wrap={false} style={{ marginBottom: 8 }}>
                <GroupHeadingPdf exp={exp} />
                <Text style={s.entryTitle}>{exp.role}</Text>
                <Text style={s.entryMeta}><Text style={coStyle(resume)}>{exp.company}</Text> · {exp.startDate} – {exp.endDate}</Text>
                <EarlierRolesPdf exp={exp} />
                {exp.bullets.map((b, i) => <Text key={i} style={s.bullet}>— {b}</Text>)}
              </View>
            ))}
          </>
        )}</Sec>
        <Sec k="education">{resume.education.length > 0 && (
          <>
            <Text style={s.sectionTitle}>Education</Text>
            {resume.education.map((edu) => <Text key={edu.id} style={{ fontSize: 9.5 }}>{edu.degree} — {edu.school}</Text>)}
          </>
        )}</Sec>
        <Sec k="skills">{resume.skills.length > 0 && <SkillsPdf resume={resume} template="executive" sep=" · " plainStyle={{ fontSize: 9.5, color: MUTED, marginTop: 12 }} />}</Sec>
        <Sec k="projects"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} align="center" only={["projects"]} /></Sec>
        <Sec k="certifications"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} align="center" only={["certifications"]} /></Sec>
        <Sec k="achievements"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} align="center" only={["achievements"]} /></Sec>
        <Sec k="languages"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} align="center" only={["languages"]} /></Sec>
        <Sec k="custom"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} align="center" only={["custom"]} /></Sec>
        </Ordered>
      </Page>
    </Document>
  );
}

// ---------- Technical ----------

function TechnicalPdf({ resume, seal, sealSoft, sealDeep }: { resume: ResumeData; seal: string; sealSoft: string; sealDeep: string }) {
  const f = pdfFonts(resume);
  const { showDividers, indent, photo } = layoutFlags(resume);
  const s = StyleSheet.create({
    page: { padding: 32, fontSize: 10, fontFamily: "Courier" },
    headerRow: { flexDirection: "row", alignItems: "center", gap: 10 },
    photo: { width: 48, height: 48, borderRadius: 4 },
    name: { fontFamily: f.display, fontSize: 16, fontWeight: 700 },
    contactLine: { fontSize: 8.5, color: seal, marginBottom: 10 },
    sectionTitle: { fontSize: 9, color: MUTED, marginTop: 10, marginBottom: 4 },
    entryTitle: { fontSize: 9.5, fontWeight: 700 },
    entryMeta: { fontSize: 8, color: MUTED, marginBottom: 2 },
    bullet: { fontSize: 9, marginLeft: indent ? 8 : 0, marginTop: 1 },
    chip: { fontSize: 8, backgroundColor: sealSoft, color: sealDeep, padding: 3, borderRadius: 2, marginRight: 4, marginBottom: 4 },
    chipsRow: { flexDirection: "row", flexWrap: "wrap" },
  });
  const entryStyle = showDividers
    ? { marginTop: 6, borderLeft: `2 solid ${seal}`, paddingLeft: 6 }
    : { marginTop: 6 };
  return (
    <Document>
      <Page size="LETTER" style={s.page}>
        <View style={s.headerRow}>
          {photo && <Image src={photo} style={s.photo} />}
          <View>
            <Text style={s.name}>{resume.contact.fullName || "Your Name"}</Text>
            <Text style={s.contactLine}>{contactLine(resume)}</Text>
          </View>
        </View>
        <Ordered c={resume.customization}>
        <Sec k="summary">{resume.summary ? (<><Text style={s.sectionTitle}>{"// summary"}</Text><Text style={{ fontSize: 9.5, fontFamily: f.body, lineHeight: 1.35 }}>{resume.summary}</Text></>) : null}</Sec>
        <Sec k="experience">{resume.experience.length > 0 && (
          <>
            <Text style={s.sectionTitle}>{"// experience"}</Text>
            {resume.experience.map((exp) => (
              <View key={exp.id} wrap={false} style={entryStyle}>
                <GroupHeadingPdf exp={exp} />
                <Text style={s.entryTitle}>{exp.role}() @ <Text style={coStyle(resume)}>{exp.company}</Text></Text>
                <Text style={s.entryMeta}>{exp.startDate} – {exp.endDate}</Text>
                <EarlierRolesPdf exp={exp} />
                {exp.bullets.map((b, i) => <Text key={i} style={{ ...s.bullet, fontFamily: f.body }}>&gt; {b}</Text>)}
              </View>
            ))}
          </>
        )}</Sec>
        <Sec k="education">{resume.education.length > 0 && (
          <>
            <Text style={s.sectionTitle}>{"// education"}</Text>
            {resume.education.map((edu) => <Text key={edu.id} style={{ fontSize: 9.5, fontFamily: f.body }}>{edu.degree} — {edu.school}</Text>)}
          </>
        )}</Sec>
        <Sec k="skills">{resume.skills.length > 0 && (
          <>
            <Text style={s.sectionTitle}>{"// stack"}</Text>
            <SkillsPdf resume={resume} template="technical" sep="  ·  " rowStyle={s.chipsRow} chipStyle={s.chip} plainStyle={{ fontSize: 9.5, fontFamily: f.body }} />
          </>
        )}</Sec>
        <Sec k="projects"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} code only={["projects"]} /></Sec>
        <Sec k="certifications"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} code only={["certifications"]} /></Sec>
        <Sec k="achievements"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} code only={["achievements"]} /></Sec>
        <Sec k="languages"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} code only={["languages"]} /></Sec>
        <Sec k="custom"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} code only={["custom"]} /></Sec>
        </Ordered>
      </Page>
    </Document>
  );
}

// ---------- Timeline ----------

function TimelinePdf({ resume, seal }: { resume: ResumeData; seal: string }) {
  const f = pdfFonts(resume);
  const { showDividers, indent, photo } = layoutFlags(resume);
  const s = StyleSheet.create({
    page: { padding: 36, fontSize: 10, fontFamily: f.body },
    headerRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    photo: { width: 56, height: 56, borderRadius: 28 },
    name: { fontFamily: f.display, fontSize: 18, fontWeight: 700 },
    contactLine: { fontSize: 9, color: MUTED, marginBottom: 10 },
    sectionTitle: { fontSize: 10, fontWeight: 700, textTransform: "uppercase", color: seal, marginTop: 10, marginBottom: 6 },
    entryWrap: { flexDirection: "row", marginBottom: 8 },
    dotCol: { width: 14, alignItems: "center" },
    dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: seal, marginTop: 3 },
    line: { width: 1, backgroundColor: "#dcd5c4", flexGrow: 1, marginTop: 2 },
    entryBody: { flex: 1 },
    entryHeader: { flexDirection: "row", justifyContent: "space-between" },
    entryTitle: { fontSize: 10, fontWeight: 700 },
    entryMeta: { fontSize: 8.5, color: MUTED },
    bullet: { fontSize: 9.5, marginLeft: indent ? 6 : 0, marginTop: 1 },
  });
  return (
    <Document>
      <Page size="LETTER" style={s.page}>
        <View style={s.headerRow}>
          {photo && <Image src={photo} style={s.photo} />}
          <View>
            <Text style={s.name}>{resume.contact.fullName || "Your Name"}</Text>
            <Text style={s.contactLine}>{contactLine(resume)}</Text>
          </View>
        </View>
        <Ordered c={resume.customization}>
        <Sec k="summary">{resume.summary ? <Text style={{ fontSize: 9.5, lineHeight: 1.4, marginBottom: 8 }}>{resume.summary}</Text> : null}</Sec>
        <Sec k="experience">{resume.experience.length > 0 && (
          <>
            <Text style={s.sectionTitle}>Experience</Text>
            {resume.experience.map((exp, idx) => (
              <View key={exp.id} style={s.entryWrap} wrap={false}>
                <GroupHeadingPdf exp={exp} />
                <View style={s.dotCol}>
                  <View style={s.dot} />
                  {showDividers && idx < resume.experience.length - 1 && <View style={s.line} />}
                </View>
                <View style={s.entryBody}>
                  <View style={s.entryHeader}>
                    <Text style={s.entryTitle}>{exp.role}</Text>
                    <Text style={s.entryMeta}>{exp.startDate} – {exp.endDate}</Text>
                  </View>
                  <Text style={[s.entryMeta, coStyle(resume)]}>{exp.company}</Text>
                  <EarlierRolesPdf exp={exp} />
                  {exp.bullets.map((b, i) => <Text key={i} style={s.bullet}>• {b}</Text>)}
                </View>
              </View>
            ))}
          </>
        )}</Sec>
        <Sec k="education">{resume.education.length > 0 && (
          <>
            <Text style={s.sectionTitle}>Education</Text>
            {resume.education.map((edu) => <Text key={edu.id} style={{ fontSize: 9.5 }}>{edu.degree} — {edu.school}</Text>)}
          </>
        )}</Sec>
        <Sec k="skills">{resume.skills.length > 0 && <SkillsPdf resume={resume} template="timeline" sep=" • " plainStyle={{ fontSize: 9.5, color: MUTED, marginTop: 8 }} />}</Sec>
        <Sec k="projects"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["projects"]} /></Sec>
        <Sec k="certifications"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["certifications"]} /></Sec>
        <Sec k="achievements"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["achievements"]} /></Sec>
        <Sec k="languages"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["languages"]} /></Sec>
        <Sec k="custom"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["custom"]} /></Sec>
        </Ordered>
      </Page>
    </Document>
  );
}

// ---------- Elegant ----------

function ElegantPdf({ resume, seal }: { resume: ResumeData; seal: string }) {
  const f = pdfFonts(resume);
  const { showDividers, indent, photo } = layoutFlags(resume);
  const s = StyleSheet.create({
    page: { padding: 40, fontSize: 10, fontFamily: f.body },
    headerRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    photo: { width: 52, height: 52, borderRadius: 26 },
    name: { fontFamily: f.display, fontSize: 18 },
    contactLine: {
      fontSize: 9, color: MUTED, marginBottom: 8, paddingBottom: 8,
      ...(showDividers ? { borderBottom: "1 solid #dcd5c4" } : {}),
    },
    sectionTitle: { fontSize: 8.5, textTransform: "uppercase", letterSpacing: 1.5, color: seal, marginTop: 12, marginBottom: 5 },
    entryHeader: { flexDirection: "row", justifyContent: "space-between" },
    entryTitle: { fontSize: 9.5, fontStyle: "italic" },
    entryMeta: { fontSize: 8.5, color: MUTED },
    bullet: { fontSize: 9.5, marginLeft: indent ? 6 : 0, marginTop: 1, lineHeight: 1.35 },
    entryBlock: showDividers
      ? { marginBottom: 6, paddingBottom: 6, borderBottom: "1 solid #ece6d8" }
      : { marginBottom: 6, paddingBottom: 6 },
  });
  return (
    <Document>
      <Page size="LETTER" style={s.page}>
        <View style={s.headerRow}>
          {photo && <Image src={photo} style={s.photo} />}
          <Text style={s.name}>{resume.contact.fullName || "Your Name"}</Text>
        </View>
        <Text style={s.contactLine}>{contactLine(resume)}</Text>
        <Ordered c={resume.customization}>
        <Sec k="summary">{resume.summary ? <Text style={{ fontSize: 9.5, lineHeight: 1.4, marginBottom: 4 }}>{resume.summary}</Text> : null}</Sec>
        <Sec k="experience">{resume.experience.length > 0 && (
          <>
            <Text style={s.sectionTitle}>Experience</Text>
            {resume.experience.map((exp) => (
              <View key={exp.id} wrap={false} style={s.entryBlock}>
                <GroupHeadingPdf exp={exp} />
                <View style={s.entryHeader}>
                  <Text style={s.entryTitle}>{exp.role}, <Text style={coStyle(resume)}>{exp.company}</Text></Text>
                  <Text style={s.entryMeta}>{exp.startDate} – {exp.endDate}</Text>
                </View>
                <EarlierRolesPdf exp={exp} />
                {exp.bullets.map((b, i) => <Text key={i} style={s.bullet}>· {b}</Text>)}
              </View>
            ))}
          </>
        )}</Sec>
        <Sec k="education">{resume.education.length > 0 && (
          <>
            <Text style={s.sectionTitle}>Education</Text>
            {resume.education.map((edu) => <Text key={edu.id} style={{ fontSize: 9.5, fontStyle: "italic" }}>{edu.degree}, {edu.school}</Text>)}
          </>
        )}</Sec>
        <Sec k="skills">{resume.skills.length > 0 && <SkillsPdf resume={resume} template="elegant" sep="  ·  " plainStyle={{ fontSize: 9.5, color: MUTED, marginTop: 10 }} />}</Sec>
        <Sec k="projects"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["projects"]} /></Sec>
        <Sec k="certifications"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["certifications"]} /></Sec>
        <Sec k="achievements"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["achievements"]} /></Sec>
        <Sec k="languages"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["languages"]} /></Sec>
        <Sec k="custom"><ExtraSectionsPdf resume={resume} titleStyle={s.sectionTitle} only={["custom"]} /></Sec>
        </Ordered>
      </Page>
    </Document>
  );
}

// ---------- Optional sections, shared by every template ----------

export function ExtraSectionsPdf({
  resume,
  titleStyle,
  code = false,
  align,
  only,
  hideTitle = false,
}: {
  resume: ResumeData;
  titleStyle: Style;
  code?: boolean;
  align?: "center";
  /** "custom" is the sections the user named themselves. */
  only?: ("projects" | "certifications" | "achievements" | "languages" | "custom")[];
  /** Leave out the section headings (the template prints its own labels). */
  hideTitle?: boolean;
}) {
  const all = extraSections(resume);
  const pick = <K extends "projects" | "certifications" | "achievements" | "languages">(k: K) =>
    !only || only.includes(k) ? all[k] : [];
  const projects = pick("projects");
  const certifications = pick("certifications");
  const languages = pick("languages");
  const achievements = pick("achievements");
  const custom = !only || only.includes("custom") ? customSections(resume) : [];
  const title = (t: string) => (code ? `// ${t.toLowerCase()}` : t);
  const text = { fontSize: 9.5, textAlign: align ?? "left", lineHeight: 1.35 } as const;
  return (
    <>
      {projects.length > 0 && (
        <View>
          {!hideTitle && <Text style={titleStyle} minPresenceAhead={40}>{title("Projects")}</Text>}
          {projects.map((p) => (
            <View key={p.id} style={{ marginBottom: 4 }} wrap={false}>
              <Text style={{ ...text, fontWeight: 700 }}>
                {p.name}
                {p.link ? <Text style={{ fontWeight: 400, color: MUTED }}>{`  ·  ${p.link}`}</Text> : null}
              </Text>
              {p.tech?.trim() ? <Text style={{ ...text, fontSize: 8.5, color: MUTED }}>{p.tech.trim()}</Text> : null}
              {p.description ? <Text style={{ ...text, color: MUTED }}>{p.description}</Text> : null}
              {projectBullets(p).map((b, i) => (
                <Text key={i} style={{ ...text, marginTop: 1 }}>• {b}</Text>
              ))}
            </View>
          ))}
        </View>
      )}
      {certifications.length > 0 && (
        <View wrap={false}>
          {!hideTitle && <Text style={titleStyle}>{title("Certifications")}</Text>}
          {certifications.map((c) => (
            <Text key={c.id} style={{ ...text, marginBottom: 2 }}>
              <Text style={{ fontWeight: 700 }}>{c.name}</Text>
              {[c.issuer, c.date].filter(Boolean).length > 0 ? ` — ${[c.issuer, c.date].filter(Boolean).join(", ")}` : ""}
            </Text>
          ))}
        </View>
      )}
      {achievements.length > 0 && (
        <View wrap={false}>
          {!hideTitle && <Text style={titleStyle}>{title("Achievements")}</Text>}
          {achievements.map((a, i) => (
            <Text key={i} style={{ ...text, marginBottom: 2 }}>• {a}</Text>
          ))}
        </View>
      )}
      {languages.length > 0 && (
        <View wrap={false}>
          {!hideTitle && <Text style={titleStyle}>{title("Languages")}</Text>}
          <Text style={text}>{languages.join("  •  ")}</Text>
        </View>
      )}
      {custom.map((s) => (
        <View key={s.id}>
          {!hideTitle && <Text style={titleStyle} minPresenceAhead={40}>{title(s.heading)}</Text>}
          {s.items.map((item) => {
            const dates = customItemDates(item);
            return (
              <View key={item.id} style={{ marginBottom: 4 }} wrap={false}>
                {align === "center" ? (
                  <>
                    <Text style={{ ...text, fontWeight: 700 }}>{item.title}</Text>
                    {dates ? <Text style={{ ...text, fontSize: 8.5, color: MUTED }}>{dates}</Text> : null}
                  </>
                ) : (
                  <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                    <Text style={{ ...text, fontWeight: 700, flex: 1 }}>{item.title}</Text>
                    {dates ? <Text style={{ ...text, fontSize: 8.5, color: MUTED }}>{dates}</Text> : null}
                  </View>
                )}
                {item.subtitle?.trim() ? <Text style={{ ...text, fontSize: 8.5, color: MUTED }}>{item.subtitle.trim()}</Text> : null}
                {item.bullets.map((b, i) => (
                  <Text key={i} style={{ ...text, marginTop: 1 }}>• {b}</Text>
                ))}
              </View>
            );
          })}
        </View>
      ))}
    </>
  );
}
