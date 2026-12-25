import { describe, expect, it } from 'vitest'
import { shortHost } from '../../../src/main/controller/sites'

describe('shortHost', () => {
  it.each([
    ['accounts.google.com', 'accounts.google.com'],
    ['accounts.google.com.signin.v2.identifier.continue.evil.example', '…evil.example'],
    ['accounts.google.com.signin.evil.co.uk:8443', '…evil.co.uk:8443'],
    // The owner is the part before the shared host.
    ['www.accounts-google-com.github.io', '…accounts-google-com.github.io'],
    // Nothing here could be left out.
    ['a-single-name-that-is-longer-than-the-limit.example', 'a-single-name-that-is-longer-than-the-limit.example'],
    ['[2001:db8:1111:2222:3333:4444:5555:6666]:8080', '[2001:db8:1111:2222:3333:4444:5555:6666]:8080'],
    ['', '']
  ])('%s', (host, expected) => {
    expect(shortHost(host)).toBe(expected)
  })
})
