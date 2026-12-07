import { configDefaults, defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Tests named *.tz.test.* replay under another time zone. Node reads TZ once per process, and
// worker threads share it, so they run in a forked worker started with TZ set.
const OTHER_TIME_ZONE = 'src/**/*.tz.test.{ts,tsx}'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    testTimeout: 30_000,
    hookTimeout: 30_000,
    projects: [
      {
        extends: true,
        test: {
          name: 'local time zone',
          exclude: [...configDefaults.exclude, OTHER_TIME_ZONE],
          // Threads start without forking a child process, so the jsdom worker comes up well
          // within vitest's fixed 60s startup window even on slow WSL filesystems where forks
          // time out.
          pool: 'threads',
        },
      },
      {
        extends: true,
        test: {
          name: 'New York time zone',
          include: [OTHER_TIME_ZONE],
          pool: 'forks',
          env: { TZ: 'America/New_York' },
        },
      },
    ],
  },
})
