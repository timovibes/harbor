import { expect, test } from './harness'

const PANELS = ['Bookmarks', 'History', 'Downloads', 'Archive', 'Settings', 'Keyboard shortcuts']

for (const [tabLayout, where] of [['top', 'along the top'], ['side', 'on the side']] as const) {
  for (const over of ['the start page', 'a page']) {
    test(`every panel opens from the menu, with tabs ${where} and over ${over}`, async ({ win, server }) => {
      test.setTimeout(60_000)
      await win.send({ type: 'settings.update', patch: { tabLayout } })
      if (over === 'a page') await win.open(server.url('/plain'))
      for (const name of PANELS) {
        await win.ui.getByRole('button', { name: 'Menu', exact: true }).click()
        // A click with the mouse, so that anything lying over the menu makes this fail.
        await win.ui.getByRole('menuitem', { name: new RegExp(`^${name}`) }).click()
        await expect(win.ui.getByRole('dialog', { name })).toBeVisible()
        await win.ui.keyboard.press('Escape')
        await expect(win.ui.getByRole('dialog')).toHaveCount(0)
      }
    })
  }
}
