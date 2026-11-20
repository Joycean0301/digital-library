/**
 * The Vietnamese user guide served by the backend at `/huong-dan/`
 * (`src/documents/static/huong-dan/`). Relative to `<base href>`, so it works
 * on the dev server (proxied) and in production.
 */
export const GUIDE_URL = 'huong-dan/'

/** Link to the guide, or to one of its sections (an element id). */
export function guideLink(anchor?: string | null): string {
  return anchor ? `${GUIDE_URL}#${anchor}` : GUIDE_URL
}
