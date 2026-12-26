import type { Page } from '@playwright/test'

/** Opens the menu behind a "more" button and chooses one of its actions. */
export async function chooseAction(page: Page, menu: string | RegExp, action: string | RegExp) {
  await page.getByRole('button', { name: menu }).click()
  await page.getByRole('menuitem', { name: action }).click()
}

/** Invites the addresses through the dialog behind the page's invite button. */
export async function invite(page: Page, addresses: string, button = 'Invite people') {
  await page.getByRole('button', { name: button, exact: true }).first().click()
  const dialog = page.getByRole('dialog', { name: /^Invite / })
  await dialog.getByLabel('Email addresses').fill(addresses)
  await dialog.getByRole('button', { name: /^Send / }).click()
}
