// Use the first available insertion point, including dates without meal anchors.
export const daySlot = (page) => page.locator('.plan-card .meal-slot').first()

export async function addDayTask(page, title) {
  await daySlot(page).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Task', { exact: true }).fill(title)
  await dialog.getByRole('button', { name: 'Add task', exact: true }).click()
}
