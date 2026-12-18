import { INVITE_DEMO, INVITE_FREE, INVITE_MESSAGE } from './copy.ts'

/** The wa.me composer with the invite filled in, leaving only the pick of a contact or group.
 * An empty line separates the paragraphs. The page's own address sits right under the free-use
 * line, so the invite names whichever role app sent it, and the demo's address under its own. */
export function whatsAppInviteUrl(demoUrl: string): string {
  const message = [
    ...INVITE_MESSAGE,
    `${INVITE_FREE}\n${window.location.origin}`,
    `${INVITE_DEMO}\n${demoUrl}`,
  ].join('\n\n')
  return `https://wa.me/?text=${encodeURIComponent(message)}`
}
