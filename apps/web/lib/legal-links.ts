// The legal notice and privacy policy the login page links to (LSSI art. 10,
// RGPD art. 13). The pages are the owner's, set per deployment on Vercel
// (`LEGAL_NOTICE_URL`, `PRIVACY_POLICY_URL`); one not set, or not https, is
// left out. Read on each request, so setting one needs no new build.

const https = (value: string | undefined) => {
  const url = value?.trim();
  return url && /^https:\/\/\S+$/i.test(url) ? url : null;
};

export function legalLinks(env: Record<string, string | undefined> = process.env) {
  return { legalNotice: https(env.LEGAL_NOTICE_URL), privacy: https(env.PRIVACY_POLICY_URL) };
}
