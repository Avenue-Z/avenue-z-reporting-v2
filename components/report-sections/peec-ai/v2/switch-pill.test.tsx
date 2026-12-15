// The one switch behind Show deltas, Show competitors and Show all brands: a kit pill holding the track and its label.
import { expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import kit from '../../organic-social/design/kit.module.css'
import f from '../design/frames.module.css'
import { SwitchPill } from './switch-pill'

const track = (b: HTMLElement) => b.querySelector('[aria-hidden="true"]') as HTMLElement

test('a kit pill with role switch, its state, its name and the label inside it', () => {
  const onClick = vi.fn()
  render(<SwitchPill label="Show things" checked onClick={onClick} />)
  const b = screen.getByRole('switch', { name: 'Show things' })
  expect([...b.classList].sort()).toEqual([kit.pill, f.switch].sort())
  expect(b.getAttribute('type')).toBe('button')
  expect(b).toHaveAttribute('aria-checked', 'true')
  // A switch has aria-checked, never aria-pressed.
  expect(b.hasAttribute('aria-pressed')).toBe(false)
  expect(b.hasAttribute('aria-disabled')).toBe(false)
  expect(b.textContent).toBe('Show things')
  fireEvent.click(b)
  expect(onClick).toHaveBeenCalledTimes(1)
})

test('on and off differ by the thumb\'s place, not by color alone', () => {
  const on = render(<SwitchPill label="A" checked onClick={() => {}} />)
  expect(track(screen.getByRole('switch')).classList.contains('bg-[#60FF80]')).toBe(true)
  expect(track(screen.getByRole('switch')).firstElementChild!.classList.contains('translate-x-4')).toBe(true)
  on.unmount()
  render(<SwitchPill label="A" checked={false} onClick={() => {}} />)
  expect(track(screen.getByRole('switch')).classList.contains('bg-white/20')).toBe(true)
  expect(track(screen.getByRole('switch')).firstElementChild!.classList.contains('translate-x-4')).toBe(false)
})

// As the Show deltas switch always did: it still says what is set, but draws off and dimmed, and stays focusable.
test('disabled keeps aria-checked, draws off and dimmed, and is not the disabled attribute', () => {
  render(<SwitchPill label="A" checked disabled onClick={() => {}} />)
  const b = screen.getByRole('switch')
  expect(b).toHaveAttribute('aria-checked', 'true')
  expect(b).toHaveAttribute('aria-disabled', 'true')
  expect(b.hasAttribute('disabled')).toBe(false)
  expect(track(b).classList.contains('bg-white/20')).toBe(true)
  expect(track(b).classList.contains('opacity-50')).toBe(true)
  expect(track(b).firstElementChild!.classList.contains('translate-x-4')).toBe(false)
})
