// @vitest-environment node
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import Page, { metadata } from './page'

const text = () => renderToStaticMarkup(createElement(Page)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

describe('the privacy policy', () => {
  test('has a title and is marked Draft at the top', () => {
    expect(String(metadata.title)).toMatch(/Privacy/)
    expect(text().trim()).toMatch(/^Draft/)
  })

  test('states the facts that are decided', () => {
    const t = text()
    for (const s of [
      'total sales',
      'orders',
      'new customers',
      'returning customers',
      'currency',
      'myshopify.com',
      'Google Cloud',
      'Neon',
      'Vercel',
      'never sold',
      'within 30 days',
      'which Avenue Z client the store belongs to',
      'when Shopify asked for deletion',
      'unless you install and open the app again',
      'Shopify requires the app to have permission to customer names, emails, phone numbers and addresses',
      'The app does not read or store them, or individual orders',
    ])
      expect(t).toContain(s)
  })

  test('states how long it is kept, who can see it, and the contact decided on 2026-12-29', () => {
    const t = text()
    expect(t).toContain('while the app is installed and you work with Avenue Z')
    expect(t).toContain('If you uninstall the app or stop working with us, we delete it within 30 days')
    expect(t).toContain('Avenue Z staff, including the engineers who run the reporting platform')
    expect(t).not.toContain('working on your account')
    expect(t).not.toContain('To be confirmed')
  })

  test('gives privacy@avenuez.com as the only address, as a mail link', () => {
    const html = renderToStaticMarkup(createElement(Page))
    expect(html).toContain('href="mailto:privacy@avenuez.com"')
    expect(text().match(/[a-z0-9._-]+@[a-z0-9-]+\.[a-z]+/gi)).toEqual(['privacy@avenuez.com'])
  })
})
