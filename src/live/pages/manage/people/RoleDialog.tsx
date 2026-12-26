import { useState } from 'react'
import { ChoiceCards, FormDialog } from '../../../../components/ui'
import type { OrgMember } from '../../../data/orgAdmin'
import styles from './People.module.css'

export type ChangeableRole = 'learner' | 'instructor'

const ROLES = [
  { value: 'learner' as const, label: 'Learner', text: 'Takes courses and earns certificates.' },
  { value: 'instructor' as const, label: 'Instructor', text: 'Writes courses and follows learners’ progress.' },
]

/** One or both roles. Everyone keeps at least one; ending someone's access is Suspend or Remove. */
export function RoleDialog({ member, busy, onSave, onClose }: { member: OrgMember; busy: boolean; onSave: (roles: ChangeableRole[]) => void; onClose: () => void }) {
  const [roles, setRoles] = useState<ChangeableRole[]>(() => ROLES.map((r) => r.value).filter((r) => member.roles.includes(r)))
  const unchanged = ROLES.every((r) => roles.includes(r.value) === member.roles.includes(r.value))
  return (
    <FormDialog title={`Change the role of ${member.fullName || member.email}`} submitLabel="Save role" busy={busy} disabled={roles.length === 0 || unchanged} onSubmit={() => onSave(roles)} onCancel={onClose}>
      <ChoiceCards legend="Role" hideLegend multiple autoFocus options={ROLES} value={roles} onChange={setRoles} disabled={busy} />
      <p role="status" className={styles.quiet}>
        {roles.length === 0 ? 'Choose at least one role. To end their access, suspend or remove them instead.' : 'Only AQS can make someone an Organization Admin.'}
      </p>
    </FormDialog>
  )
}
