import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, type Page } from 'playwright'
import { snapshotSchema } from '@flush/protocol'

const lobby = 'http://127.0.0.1:5173/'

function observe(page: Page) {
  page.setDefaultTimeout(8000)
  const frames: string[] = []
  page.on('websocket', (socket) => {
    if (socket.url().endsWith('/live')) {
      socket.on('framereceived', ({ payload }) => frames.push(payload.toString()))
    }
  })
  return frames
}

test('private browser game survives a refresh and deals again', async (t) => {
  const executablePath = process.env.CHROMIUM_PATH
  const browser = await chromium.launch(executablePath ? { executablePath } : {})
  t.after(() => browser.close())
  const host = await browser.newPage()
  const guest = await browser.newPage({
    viewport: { width: 360, height: 760 },
    isMobile: true,
    hasTouch: true,
  })
  const pages = [host, guest]
  const [hostFrames, guestFrames] = [observe(host), observe(guest)]
  await Promise.all(pages.map((p) => p.goto(lobby)))
  await host.getByLabel('Your name').fill('Alex')
  await host.keyboard.press('Enter')
  const link = await host.getByLabel('Invite link').inputValue()
  // Opening the invite in an existing lobby changes just the URL fragment.
  await guest.getByText('Server online').waitFor()
  await guest.goto(link)
  await guest.getByText('You’re invited').waitFor()
  await guest.getByLabel('Your name').fill('Sam')
  await guest.getByRole('button', { name: 'Join table' }).click()
  await host.getByRole('button', { name: 'Start hand' }).click()
  await Promise.all(pages.map((p) => p.getByText(/Hand 1 · preflop/i).waitFor()))
  assert.equal(new URL(guest.url()).hash, '')
  const before = snapshotSchema.parse(JSON.parse(guestFrames.at(-1)!))
  await guest.reload()
  await guest.getByText(/Hand 1 · preflop/i).waitFor()
  const after = snapshotSchema.parse(JSON.parse(guestFrames.at(-1)!))
  assert.deepEqual(after.players[1]!.hole, before.players[1]!.hole)
  const [dealer, other] = before.button === 'A' ? [host, guest] : [guest, host]
  await dealer.context().setOffline(true)
  await dealer.getByText('Reconnecting…').waitFor()
  assert(await dealer.getByRole('button', { name: 'Call 10' }).isDisabled())
  await dealer.context().setOffline(false)
  await dealer.getByText('Connected', { exact: true }).waitFor()
  await dealer.getByRole('spinbutton').fill('60')
  await dealer.getByRole('button', { name: 'Raise to 60' }).click()
  await other.getByRole('button', { name: 'Call 40' }).click()
  for (const street of ['flop', 'turn', 'river']) {
    await other.getByText(new RegExp('Hand 1 · ' + street, 'i')).waitFor()
    for (const page of [other, dealer])
      await page.getByRole('button', { name: 'Check', exact: true }).click()
  }
  for (const page of pages) {
    await page.getByText(/Hand 1 · complete/i).waitFor()
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert.equal(await page.getByText('Pot 120').count(), 1)
  }
  await host.getByRole('button', { name: 'Deal next hand' }).click()
  await other.getByRole('button', { name: 'Fold' }).click()
  for (const page of pages) await page.getByText(/Hand 2 · complete/i).waitFor()

  for (const frames of [hostFrames, guestFrames]) {
    for (const raw of frames) {
      const frame = snapshotSchema.parse(JSON.parse(raw))
      if (!frame.hand) continue
      const opponent = frame.players.find((p) => p.id !== frame.you)!
      const showdown = frame.hand === 1 && frame.street === 'complete'
      assert.equal(Boolean(opponent.hole), showdown)
      if (frame.hand === 2) assert.notEqual(frame.button, before.button)
    }
  }
})
