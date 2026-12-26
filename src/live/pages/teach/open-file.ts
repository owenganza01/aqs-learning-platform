import { mediaUrl, resourceViewUrl } from '../../data/learning'
import { startDownload } from '../../unsaved-context'

/**
 * A10: open a lesson file for course staff, as a learner would get it (a 15-minute URL from
 * media-url). "Preview" shows a PDF or image in a new tab; "Download" saves it. The tab is opened
 * before the URL is fetched, so pop-up blockers allow it, and it cannot reach back to this page.
 */
export async function openFile(id: string, view: boolean): Promise<void> {
  if (!view) {
    startDownload((await mediaUrl('resource', id)).url)
    return
  }
  const tab = window.open('', '_blank')
  if (tab) tab.opener = null
  try {
    const { url } = await resourceViewUrl(id)
    if (tab) tab.location.href = url
    else window.location.assign(url)
  } catch (error) {
    tab?.close()
    throw error
  }
}
