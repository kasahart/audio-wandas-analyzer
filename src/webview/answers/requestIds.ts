/**
 * The ids a page asks its host under. Panels share one backend, which tells requests apart by id alone, and a page
 * can be replaced (another folder opened) while its requests still run. So an id carries a part of this page's own:
 * a count alone starts again in every page, and one page then gets another's answer (issue #1059).
 */
const PAGE = Math.random().toString(36).slice(2, 10).padEnd(8, '0');
let count = 0;

/** A request id no other page, and no other request of this page, has: `prefix-page-count`. */
export function pageRequestId(prefix: string): string {
    return `${prefix}-${PAGE}-${(++count).toString(36)}`;
}
