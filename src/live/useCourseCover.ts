import { useEffect, useState } from 'react'
import { mediaUrl, publicThumbnailUrl } from './data/learning'

/*
 * The picture of a course (issue 50). A public one has a public address. A members-only one is private (T8): media-url
 * checks that this person may see the course and signs an address for 15 minutes. Each address is kept in page memory
 * until a minute before it ends, so a list and the next page ask once; a refusal or failure is not kept.
 */
type Kept = { link: Promise<string>; until: number }
const kept = new Map<string, Kept>()

function membersCover(courseId: string, path: string): Promise<string> {
  const known = kept.get(path)
  if (known && Date.now() < known.until) return known.link
  const entry: Kept = {
    until: Infinity,
    link: mediaUrl('thumbnail', courseId).then(({ url, expiresAt }) => {
      entry.until = Date.parse(expiresAt) - 60_000
      return url
    }),
  }
  kept.set(path, entry)
  entry.link.catch(() => kept.delete(path))
  return entry.link
}

/**
 * `url`: the picture to show. `artwork`: show the course's artwork, because it has no picture or this one can't be
 * shown. Neither: the address is on its way, so the plain box shows. Give `onError` to the image.
 */
export function useCourseCover({ id, thumbnailPath = null }: { id: string; thumbnailPath?: string | null }): { url: string | null; artwork: boolean; onError?: () => void } {
  const path = thumbnailPath?.startsWith('course-thumbnails/') ? null : thumbnailPath
  const [signed, setSigned] = useState<{ path: string; url: string | null } | null>(null)
  useEffect(() => {
    if (!path) return
    let current = true
    membersCover(id, path).then(
      (url) => current && setSigned({ path, url }),
      () => current && setSigned({ path, url: null }),
    )
    return () => {
      current = false
    }
  }, [id, path])

  if (!path) {
    const url = publicThumbnailUrl(thumbnailPath)
    return { url, artwork: url === null }
  }
  const now = signed?.path === path ? signed : null
  return { url: now?.url ?? null, artwork: now !== null && now.url === null, onError: () => setSigned({ path, url: null }) }
}
