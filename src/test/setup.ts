// Runs before every test file: each test starts signed out, with nothing stored
import { beforeEach } from 'vitest'

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})
