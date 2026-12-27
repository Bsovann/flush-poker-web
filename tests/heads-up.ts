import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, type Page } from 'playwright'
import { ackSchema, snapshotSchema } from '@flush/protocol'

const lobby = process.env.BETA_TEST_ORIGIN ?? 'http://127.0.0.1:5173/'

function launch() {
  const executablePath = process.env.CHROMIUM_PATH
  const spki = process.env.BETA_TEST_CERT_SPKI
  return chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    ...(spki ? { args: ['--ignore-certificate-errors-spki-list=' + spki] } : {}),
  })
}

async function createTable(page: Page) {
  await page.getByLabel('Your name').fill('Alex')
  const code = process.env.BETA_HOST_CODE
  if (code) await page.getByLabel('Beta host code').fill(code)
  await page.keyboard.press('Enter')
}

function observe(page: Page) {
  page.setDefaultTimeout(8000)
  const frames: string[] = []
  page.on('websocket', (socket) => {
    if (socket.url().endsWith('/live')) {
      socket.on('framereceived', ({ payload }) => {
        const raw = payload.toString()
        if (!ackSchema.safeParse(JSON.parse(raw)).success) frames.push(raw)
      })
    }
  })
  return frames
}

test('a snapshot and an unrelated acknowledgement cannot unlock a pending request', async (t) => {
  const browser = await launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  let release: (() => void) | undefined
  await page.routeWebSocket('**/live', (socket) => {
    const server = socket.connectToServer()
    server.onMessage((raw) => {
      const result = ackSchema.safeParse(JSON.parse(raw.toString()))
      if (!result.success) return socket.send(raw)
      release = () => socket.send(raw)
      socket.send(JSON.stringify({ type: 'ack', requestId: result.data.requestId + 1 }))
    })
  })
  await page.goto(lobby)
  await createTable(page)
  await page.getByRole('button', { name: 'Sit out next hand' }).click()
  const resume = page.getByRole('button', { name: 'Play next hand' })
  await resume.waitFor()
  assert(release)
  assert(await resume.isDisabled())
  release()
  await resume.click()
  await page.getByRole('button', { name: 'Sit out next hand' }).waitFor()
})

test('private browser game survives a refresh and deals again', async (t) => {
  const browser = await launch()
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
  await guest.getByRole('button', { name: 'Beta privacy' }).focus()
  await guest.keyboard.press('Enter')
  await guest.getByRole('dialog', { name: 'Beta privacy' }).waitFor()
  await guest.keyboard.press('Escape')
  assert(await guest.getByRole('dialog').isHidden())
  await createTable(host)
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

test('six browser profiles fill a table and finish two hands', async (t) => {
  const browser = await launch()
  t.after(() => browser.close())
  const host = await browser.newPage({ viewport: { width: 360, height: 760 } })
  const frames = observe(host)
  await host.goto(lobby)
  await createTable(host)
  const link = await host.getByLabel('Invite link').inputValue()
  const pages = [host]
  for (const name of ['Sam', 'Lee', 'Jo', 'Dana', 'Avery']) {
    const guest = await browser.newPage()
    observe(guest)
    await guest.goto(link)
    await guest.getByLabel('Your name').fill(name)
    await guest.getByRole('button', { name: 'Join table' }).click()
    await guest.getByText('Connected', { exact: true }).waitFor()
    pages.push(guest)
  }

  function latest() {
    return frames
      .map((raw) => snapshotSchema.safeParse(JSON.parse(raw)))
      .findLast((result) => result.success)?.data
  }
  for (const number of [1, 2]) {
    await host.getByRole('button', { name: number === 1 ? 'Start hand' : 'Deal next hand' }).click()
    await host.getByText(new RegExp('Hand ' + number + ' · preflop', 'i')).waitFor()
    if (number === 1) {
      await host.getByRole('button', { name: 'Mute reactions' }).click()
      await pages[1]!.getByRole('button', { name: 'Applaud' }).click()
      await pages[2]!.getByText('Sam 👏', { exact: true }).waitFor()
      const applause = host.getByText('Sam 👏', { exact: true })
      assert.equal(await applause.count(), 0)
      await host.getByRole('button', { name: 'Unmute reactions' }).click()
      await host.getByRole('button', { name: 'Mute reactions', exact: true }).waitFor()
      assert.equal(await applause.count(), 0)
      await pages[2]!.getByRole('button', { name: 'Celebrate' }).click()
      await host.getByText('Lee 🎉', { exact: true }).waitFor()
    }
    for (let folds = 0; folds < 5; folds++) {
      const view = latest()!
      assert.equal(view.players.length, 6)
      const actor = view.players.findIndex((p) => p.id === view.turn)
      await pages[actor]!.getByRole('button', { name: 'Fold', exact: true }).click()
      const until = Date.now() + 4000
      while (latest()?.revision === view.revision && Date.now() < until) {
        await new Promise((resolve) => setTimeout(resolve, 20))
      }
      assert.notEqual(latest()?.revision, view.revision)
    }
    await host.getByText(new RegExp('Hand ' + number + ' · complete', 'i')).waitFor()
    assert.equal(
      latest()?.players.reduce((total, p) => total + p.stack, 0),
      12000,
    )
    assert(await host.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
})
