// How big a file may be. In its own small file, because the pages in the browser use it too.

/** Photos and Excel files. */
export const MAX_UPLOAD = 6 * 1024 * 1024;
/** The file with sales from a computer without internet. next.config.ts and docker/Caddyfile let a little more in. */
export const MAX_SALES_FILE = 30 * 1024 * 1024;
