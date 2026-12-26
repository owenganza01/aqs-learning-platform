import { Select, TextField } from '../../../../components/ui'
import { ORGANIZATION_TYPE_OPTIONS } from '../../../../lib/workspace-request'
import { SaveArea } from '../../../components/SaveBar/SaveBar'
import { useSaveable } from '../../../components/SaveBar/save-context'
import { setOrganizationProfile, type OrganizationProfile } from '../../../data/onboarding'
import { platformActions, type PlatformOrg } from '../../../data/platform'
import { useDraft } from '../../../useDraft'
import styles from './Organization.module.css'

/** The name (0048) and the profile (WP3, 0021). Both are plain fields with one save bar; the database checks each. */
export function DetailsView({ org, profile, onSaved }: { org: PlatformOrg; profile: OrganizationProfile | null | undefined; onSaved: () => void }) {
  return (
    <SaveArea onSaved={onSaved} className={styles.view} barClassName={styles.bar}>
      <Name org={org} />
      {profile !== undefined ? <Profile orgId={org.id} profile={profile} /> : null}
    </SaveArea>
  )
}

function Name({ org }: { org: PlatformOrg }) {
  const { draft, dirty, edit, discard, markSaved } = useDraft({ name: org.name })
  const name = draft.name.trim().replace(/\s+/g, ' ')
  const problem = name.length < 2 ? 'Enter the organization’s name.' : null
  const { save } = useSaveable({
    label: 'Save name',
    done: `The name is now ${name}.`,
    dirty,
    problem,
    save: async () => {
      await platformActions.rename(org.id, name)
      edit({ name })
      markSaved({ name })
    },
    discard,
    reveal: () => document.getElementById('organization-name')?.focus(),
  })
  return (
    <form
      className={styles.panel}
      aria-labelledby="name-heading"
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
    >
      <h2 id="name-heading" className={styles.heading}>
        Name
      </h2>
      <TextField
        id="organization-name"
        label="Organization name"
        hint={`Members and learners see it. The web address stays /o/${org.slug}, and certificates already issued keep the name printed on them.`}
        value={draft.name}
        maxLength={200}
        error={dirty && problem ? problem : undefined}
        onChange={(e) => edit({ name: e.target.value })}
      />
    </form>
  )
}

function Profile({ orgId, profile }: { orgId: string; profile: OrganizationProfile | null }) {
  const { draft, dirty, edit, discard, markSaved } = useDraft({
    organizationType: profile?.organizationType ?? '',
    country: profile?.country ?? '',
    website: profile?.website ?? '',
    contactName: profile?.contactName ?? '',
    contactEmail: profile?.contactEmail ?? '',
  })
  // The fields to complete, in the order they are shown.
  const missing: Array<{ id: string; text: string }> = [
    ...(draft.organizationType ? [] : [{ id: 'profile-type', text: 'Choose the type of organization.' }]),
    ...(draft.country.trim().length >= 2 ? [] : [{ id: 'profile-country', text: 'Enter the country.' }]),
    ...(draft.contactName.trim().length >= 2 ? [] : [{ id: 'profile-contact-name', text: 'Enter the contact’s name.' }]),
    ...(draft.contactEmail.includes('@') ? [] : [{ id: 'profile-contact-email', text: 'Enter the contact’s email address.' }]),
  ]
  const errorOf = (id: string) => (dirty ? missing.find((m) => m.id === id)?.text : undefined)
  const { save } = useSaveable({
    label: 'Save profile',
    done: 'The organization profile was saved.',
    dirty,
    problem: missing.length > 0 ? missing.map((m) => m.text).join(' ') : null,
    save: async () => {
      const values = { organizationType: draft.organizationType, country: draft.country.trim(), website: draft.website.trim(), contactName: draft.contactName.trim(), contactEmail: draft.contactEmail.trim() }
      await setOrganizationProfile(orgId, { ...values, website: values.website || null })
      edit(values)
      markSaved(values)
    },
    discard,
    reveal: () => document.getElementById(missing[0]?.id ?? 'profile-type')?.focus(),
  })
  return (
    <form
      className={styles.panel}
      aria-labelledby="profile-heading"
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
    >
      <h2 id="profile-heading" className={styles.heading}>
        Profile
      </h2>
      <p className={styles.quiet}>Seen by this organization’s admins and by AQS.</p>
      <div className={styles.fields}>
        <Select
          id="profile-type"
          label="Type of organization"
          value={draft.organizationType}
          error={errorOf('profile-type')}
          onChange={(e) => edit({ organizationType: e.target.value })}
          options={[{ value: '', label: 'Choose a type' }, ...ORGANIZATION_TYPE_OPTIONS]}
        />
        <TextField id="profile-country" label="Country" value={draft.country} error={errorOf('profile-country')} onChange={(e) => edit({ country: e.target.value })} />
        <TextField id="profile-contact-name" label="Primary contact name" value={draft.contactName} error={errorOf('profile-contact-name')} onChange={(e) => edit({ contactName: e.target.value })} />
        <TextField id="profile-contact-email" label="Primary contact email" type="email" value={draft.contactEmail} error={errorOf('profile-contact-email')} onChange={(e) => edit({ contactEmail: e.target.value })} />
        <TextField id="profile-website" label="Website" optional type="url" value={draft.website} onChange={(e) => edit({ website: e.target.value })} />
      </div>
      <button type="submit" hidden />
    </form>
  )
}
