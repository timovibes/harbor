import { expect, test } from 'vitest'
import { capabilityText, permissionText } from '../../../src/renderer/src/surfaces/permission-text'

test('a remembered answer reads like the question did', () => {
  expect(capabilityText('camera')).toBe('use your camera')
  expect(capabilityText('multiple-downloads')).toBe(permissionText({ kind: 'multiple-downloads', detail: null }))
  expect(capabilityText('open-external:mailto')).toBe('open your email app')
  expect(capabilityText('open-external:zoommtg')).toBe('open another app on this computer (zoommtg)')
})

test('a capability this version does not know is shown as it is', () => {
  expect(capabilityText('midi')).toBe('use “midi”')
  expect(capabilityText('constructor')).toBe('use “constructor”')
})
