import { defineConfig } from 'vitest/config'

// Windows: ổ đĩa `d:` và `D:` bị v8 coi là hai file khác nhau, làm coverage nhân đôi.
const root = process.cwd().replace(/^[a-z]:/, (drive) => drive.toUpperCase())

export default defineConfig({
  root,
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/server.ts'],
      thresholds: {
        lines: 90,
        functions: 90,
        branches: 80,
        statements: 90,
      },
    },
  },
})
