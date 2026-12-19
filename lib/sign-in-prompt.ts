// The words of the sign-in prompts (save, apply, hide), written once. No database code: client components import this.

export type PromptAction = "save" | "apply" | "hide";

export const PROMPT_RETURN_NOTE =
  "After you sign in, you come back to this job and the same step, not to the home page.";

export function promptCopy(
  action: PromptAction,
  job: { title: string; company: string },
): { heading: string; body: string } {
  if (action === "save") {
    return {
      heading: "Sign in to save this job",
      body: `Saving puts ${job.title} · ${job.company} in your tracker, so you can come back to it.`,
    };
  }
  if (action === "apply") {
    return {
      heading: "Sign in to apply",
      body: `Applying needs an account. After you sign in, Lettr opens ${job.company}'s own page for ${job.title}.`,
    };
  }
  return {
    heading: "Sign in to hide this job",
    body: "Hiding a job teaches Lettr what you do not want to see, so it is kept in your account.",
  };
}
