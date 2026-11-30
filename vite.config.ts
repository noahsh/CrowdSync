import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const repository = process.env.GITHUB_REPOSITORY?.split('/')[1]
const repositoryBase = repository ? `/${repository}/` : '/'

export default defineConfig(({ command }) => {
  const isPagesBuild =
    command === 'build' && process.env.GITHUB_ACTIONS === 'true' && repository !== undefined

  return {
    // Dev must stay at the root so Playwright's baseURL and local QR links work.
    // GitHub Actions env vars are present for CI test runs too, so scope the
    // subpath to build commands only.
    base: process.env.VITE_BASE ?? (isPagesBuild ? repositoryBase : '/'),
    plugins: [react()],
    server: {
      port: 5180,
      strictPort: true,
    },
    preview: {
      port: 4188,
      strictPort: true,
    },
  }
})
