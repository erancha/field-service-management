// Runs in the "New York time zone" project of vitest.config.ts, whose worker starts with TZ set.
import { expect, test } from 'vitest'
import { playsToTheEnd } from './replayHarness.ts'
import { SAMPLE } from './sampleFixture.ts'

test('replays under another time zone', async () => {
  expect(new Date('2026-12-07T12:00:00Z').getTimezoneOffset()).toBe(300)

  await playsToTheEnd(SAMPLE)
})
