import { Text, View } from "@react-pdf/renderer";
import type { Style } from "@react-pdf/types";
import { joinSkills } from "@/lib/resume-sections";
import { resolveAccent, softenHex, skillChipsOn } from "@/lib/customization";
import type { ResumeData } from "@/lib/types";

/** PDF twin of SkillsPreview: chips or one plain line, by the "Skills as chips" switch. */
export function SkillsPdf({
  resume,
  template,
  sep,
  plainStyle,
  chipStyle,
  rowStyle,
}: {
  resume: ResumeData;
  template: string;
  sep: string;
  plainStyle?: Style;
  chipStyle?: Style;
  rowStyle?: Style;
}) {
  if (skillChipsOn(resume.customization, template, resume.skillsGrouped)) {
    const seal = resolveAccent(resume.customization?.accentColor);
    const chip: Style = chipStyle ?? {
      fontSize: 8.5,
      backgroundColor: softenHex(seal),
      color: seal,
      paddingVertical: 2,
      paddingHorizontal: 6,
      borderRadius: 8,
      marginRight: 4,
      marginBottom: 4,
    };
    return (
      <View style={rowStyle ?? { flexDirection: "row", flexWrap: "wrap", marginTop: 2 }}>
        {resume.skills.map((k) => (
          <Text key={k} style={chip}>
            {k}
          </Text>
        ))}
      </View>
    );
  }
  return <Text style={plainStyle}>{joinSkills(resume, sep)}</Text>;
}
