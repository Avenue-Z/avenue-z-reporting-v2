import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PdfButton } from './pdf-button'

const ID = '668e89ad-b31a-4cfb-b47f-fafb7d7bb1ee'
const fetchMock = vi.fn()
const clicked = vi.fn()
const click = () => fireEvent.click(screen.getByRole('button'))
const answer = (status: number, body: BodyInit, headers: Record<string, string> = {}) => new Response(body, { status, headers })

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  URL.createObjectURL = vi.fn(() => 'blob:pdf')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicked(this.download) })
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks() })

it('asks for this version, says it is working, then downloads the file under the name the server gave', async () => {
  let finish!: (r: Response) => void
  fetchMock.mockReturnValue(new Promise((r) => { finish = r }))
  render(<PdfButton versionId={ID} />)
  expect(screen.getByRole('button')).toHaveTextContent('Download PDF')
  click()
  expect(screen.getByRole('button')).toBeDisabled()
  expect(screen.getByRole('button')).toHaveTextContent('Preparing PDF…')
  click()
  expect(fetchMock).toHaveBeenCalledTimes(1)
  const [url, options] = fetchMock.mock.calls[0]
  expect(url).toBe('/api/export/aeo-opportunity-model/pdf')
  expect([options.method, JSON.parse(options.body)]).toEqual(['POST', { versionId: ID }])
  finish(answer(200, 'x', { 'content-disposition': "attachment; filename=\"a_.pdf\"; filename*=UTF-8''AEO%20Opportunity%20-%20Caf%C3%A9.pdf" }))
  await waitFor(() => expect(clicked).toHaveBeenCalledWith('AEO Opportunity - Café.pdf'))
  expect(screen.getByRole('button')).toBeEnabled()
  expect(screen.queryByRole('alert')).toBeNull()
})

it.each([
  [403, { error: 'forbidden' }, "You don't have access to this PDF."],
  [404, { error: 'not-found' }, 'This version is no longer available.'],
  [409, { error: 'not-checked' }, 'Check the matches before making a PDF.'],
  [409, { error: 'not-reviewed' }, 'Someone needs to mark this version reviewed first.'],
  [413, { error: 'too-large' }, 'This report is too large to export as a PDF.'],
  [504, { error: 'still-loading' }, 'The PDF took too long. Try again.'],
  [500, { error: 'render-failed' }, "Couldn't make the PDF. Try again."],
  [400, { error: 'bad-request' }, "Couldn't make the PDF. Try again."],
])('a %i says what happened and lets staff try again', async (status, body, text) => {
  fetchMock.mockResolvedValue(answer(status, JSON.stringify(body)))
  render(<PdfButton versionId={ID} />)
  click()
  expect(await screen.findByRole('alert')).toHaveTextContent(text)
  expect(screen.getByRole('button')).toBeEnabled()
  expect(clicked).not.toHaveBeenCalled()
})

it('a platform error page that is not JSON reads as a failure', async () => {
  fetchMock.mockResolvedValue(answer(502, '<html>'))
  render(<PdfButton versionId={ID} />)
  click()
  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't make the PDF. Try again.")
})

it('a dropped connection says so, and the next try clears the message', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('network'))
  fetchMock.mockReturnValueOnce(new Promise(() => {}))
  render(<PdfButton versionId={ID} />)
  click()
  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't make the PDF. Try again.")
  click()
  expect(screen.queryByRole('alert')).toBeNull()
})

it('gives up after 70 seconds with no answer', async () => {
  vi.useFakeTimers()
  fetchMock.mockImplementation((_url: string, { signal }: { signal: AbortSignal }) => new Promise((_, reject) => { signal.addEventListener('abort', () => reject(new Error('aborted'))) }))
  render(<PdfButton versionId={ID} />)
  click()
  await act(() => vi.advanceTimersByTimeAsync(69_000))
  expect(screen.getByRole('button')).toBeDisabled()
  await act(() => vi.advanceTimersByTimeAsync(1_500))
  vi.useRealTimers()
  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't make the PDF. Try again.")
})
