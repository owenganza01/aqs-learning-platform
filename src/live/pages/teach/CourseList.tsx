import type { ReactNode } from 'react'
import { EmptyState, Pagination, Table, Tabs, TextField, usePagination, type TableColumn } from '../../../components/ui'
import styles from './Courses.module.css'
import members from '../shared/Members.module.css'
import type { OrgCourse } from '../../data/authoring'
import { useListAddress } from '../../useListAddress'

const STATUSES: ReadonlyArray<OrgCourse['status']> = ['published', 'draft', 'archived']
const PAGE_SIZE = 10

/**
 * Find a course by title or status, a page at a time. Used by an organization's courses and by the platform's.
 * Archived courses are kept apart: "Current" is everything that can still be taught or edited.
 */
export function CourseList<C extends OrgCourse>({ list, columns, label, empty }: { list: C[]; columns: Array<TableColumn<C>>; label: string; empty: ReactNode }) {
  const { params, term, page, text, setText, change } = useListAddress()
  const status = STATUSES.find((s) => s === params.get('status')) ?? 'current'
  const needle = text.trim().toLowerCase()
  const visible = studioOrder(list).filter((c) => (status === 'current' ? c.status !== 'archived' : c.status === status) && c.title.toLowerCase().includes(needle))
  const paged = usePagination(visible, PAGE_SIZE, '', {
    page: text.trim() === term ? page : 1,
    setPage: (next) => change({ q: text.trim(), page: next > 1 ? String(next) : '' }),
  })
  const count = (s: OrgCourse['status']) => list.filter((c) => c.status === s).length
  return (
    <>
      {list.length > 0 ? (
        <Tabs
          label="Filter courses by status"
          value={status}
          onChange={(id) => change({ status: id === 'current' ? '' : id, page: '' })}
          items={[
            { id: 'current', label: 'Current', count: list.length - count('archived'), content: null },
            { id: 'published', label: 'Published', count: count('published'), content: null },
            { id: 'draft', label: 'Drafts', count: count('draft'), content: null },
            { id: 'archived', label: 'Archived', count: count('archived'), content: null },
          ]}
        />
      ) : null}
      <section className={styles.panel} aria-label={label}>
        {list.length > 0 ? (
          <div className={members.toolbar}>
            <TextField id="course-search" label="Search by title" type="search" value={text} onChange={(e) => setText(e.target.value)} />
          </div>
        ) : null}
        <div className={styles.tableWrap}>
          <Table
            caption={label}
            columns={columns}
            rows={paged.items}
            getRowKey={(c) => c.id}
            emptyMessage={
              list.length === 0 ? (
                empty
              ) : (
                needle ? (
                  <EmptyState title="No courses match" description="Try another title, or choose a different tab." />
                ) : (
                  <EmptyState title="No courses here" description="Choose a different tab to see your other courses." />
                )
              )
            }
          />
        </div>
        {paged.pageCount > 1 ? (
          <Pagination label="Courses" noun="courses" singular="course" page={paged.page} pageCount={paged.pageCount} start={paged.start} end={paged.end} total={paged.total} onPageChange={paged.setPage} />
        ) : null}
      </section>
    </>
  )
}

/** Phase 3 (audit E3): published courses first, then drafts, archived courses last; titles A–Z within each. */
const STUDIO_RANK: Record<OrgCourse['status'], number> = { published: 0, draft: 1, archived: 2 }
function studioOrder<C extends OrgCourse>(list: C[]): C[] {
  return [...list].sort((a, b) => STUDIO_RANK[a.status] - STUDIO_RANK[b.status] || a.title.localeCompare(b.title))
}
