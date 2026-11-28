/** The short privacy promise shown on the home page, pricing page and builder. */
export const PRIVACY_NOTE =
  "Your resume is yours. We never sell your data. Photos are cleaned in your browser before upload (location and camera details removed). Delete your account and everything in it any time from your dashboard.";

export function PrivacyNote({ className = "" }: { className?: string }) {
  return (
    <p className={`text-xs text-slate leading-relaxed ${className}`}>
      <span aria-hidden="true">🔒 </span>
      {PRIVACY_NOTE}
    </p>
  );
}

/**
 * Shown next to every upload box. It says only what /privacy says: the file is not sold or given to
 * employers, and where AI helps the text goes to our AI provider, which does not train on it.
 */
export const UPLOAD_NOTE =
  "We never sell your file or share it with employers. Where AI helps, only the text goes to our AI provider, and they don't train on it.";

export function UploadNote({ className = "" }: { className?: string }) {
  return (
    <p className={`text-xs text-slate leading-relaxed ${className}`}>
      <span aria-hidden="true">🔒 </span>
      {UPLOAD_NOTE}
    </p>
  );
}
