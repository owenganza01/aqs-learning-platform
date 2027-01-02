/* Web addresses made from names. Pure, so unit tests and the public pages can use them without the data files. */

/** A URL-safe slug of at most `max` characters (the database checks the format again). */
export function slugify(value: string, max = 80): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, max)
    .replace(/-+$/, '')
}

/** A web address suggested from an organization's name: 3 to 63 characters. */
export function suggestSlug(name: string): string {
  const slug = slugify(name, 63)
  return slug.length >= 3 ? slug : `${slug || 'org'}-workspace`.slice(0, 63)
}
