export const EXPIRY_GRACE_DAYS = 7;
export const LOCAL_TOMBSTONE_RETENTION_DAYS = 30;
export const PUSH_BATCH_SIZE = 200;
export const PULL_PAGE_SIZE = 500;
export const MAX_BODY_CHARS = 200_000;
export const MAX_ANCHOR_EXACT_CHARS = 2000;
export const ANCHOR_CONTEXT_CHARS = 32;
/** Profile of notes from clients without profile support; always listed by GET /api/profiles. */
export const DEFAULT_PROFILE = "default";
export const MAX_PROFILE_CHARS = 50;
/** Profile names: lowercase letters, digits, _ and - (same character set as tags), 1..50 chars. */
export const PROFILE_RX = /^[\p{Ll}\p{Lo}\p{N}_-]+$/u;
/** Query keys removed during URL normalization; plus any key starting with "utm_". */
export const TRACKING_PARAMS = [
  "fbclid",
  "gclid",
  "dclid",
  "gbraid",
  "wbraid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "_ga",
  "_gl",
  "igshid",
  "yclid",
  "twclid",
  "ref_src",
  "si",
  "spm",
  "_hsenc",
  "_hsmi",
  "mkt_tok",
];
