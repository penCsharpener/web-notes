export const EXPIRY_GRACE_DAYS = 7;
export const LOCAL_TOMBSTONE_RETENTION_DAYS = 30;
export const PUSH_BATCH_SIZE = 200;
export const PULL_PAGE_SIZE = 500;
export const MAX_BODY_CHARS = 200_000;
export const MAX_ANCHOR_EXACT_CHARS = 2000;
export const ANCHOR_CONTEXT_CHARS = 32;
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
