import type { DownloadItem } from '@shared/types'
import { CircleCheck, CircleX, Download, FolderOpen, Pause, Play, X } from 'lucide-react'
import { useLayoutEffect } from 'react'
import { send, useSnapshot } from '../../store'
import { Button, IconButton } from '../../ui'
import { formatBytes, formatWhen, siteName } from '../format'
import { useRovingList } from '../useRovingList'
import { PanelEmpty, PanelSheet } from './PanelSheet'
import './downloads.css'

const NONE: DownloadItem[] = []
/** Cut off by the network, but able to go on from there. */
const isStalled = (item: DownloadItem): boolean => item.state === 'interrupted' && item.canResume
const isRunning = (item: DownloadItem): boolean =>
  item.state === 'progressing' || item.state === 'paused' || isStalled(item)

export function DownloadsPanel() {
  const downloads = useSnapshot((s) => s.snapshot?.downloads ?? NONE)
  const items = [...downloads].sort((a, b) => b.startedAt - a.startedAt)
  const list = useRovingList<HTMLUListElement>(items.map((item) => item.id))
  useLayoutEffect(list.focusFirst, [])

  return (
    <PanelSheet
      title="Downloads"
      tools={
        <Button
          variant="quiet"
          disabled={items.every(isRunning)}
          onClick={() => send({ type: 'download.clearFinished' })}
        >
          Clear finished
        </Button>
      }
    >
      {items.length === 0 && <PanelEmpty title="No downloads yet">Files you download will show up here.</PanelEmpty>}
      <ul ref={list.ref} onKeyDown={list.onKeyDown} className="download-list">
        {items.map((item) => (
          <DownloadRow key={item.id} item={item} rowProps={list.rowProps(item.id)} tabIndex={list.tabIndexFor(item.id)} />
        ))}
      </ul>
    </PanelSheet>
  )
}

interface RowProps {
  item: DownloadItem
  rowProps: ReturnType<ReturnType<typeof useRovingList>['rowProps']>
  tabIndex: 0 | -1
}

function DownloadRow({ item, rowProps, tabIndex }: RowProps) {
  const done = item.state === 'completed'
  const failed = item.state === 'cancelled' || item.state === 'interrupted'
  const Icon = done ? CircleCheck : failed ? CircleX : Download
  const { id, filename } = item

  return (
    <li className="download-row" data-state={item.state}>
      <Icon size={20} aria-hidden />
      <button
        type="button"
        className="download-main"
        // Only a finished file can be opened, but the row stays reachable so its state can be read.
        aria-disabled={!done}
        onClick={() => {
          if (done) send({ type: 'download.open', id })
        }}
        {...rowProps}
      >
        <span className="download-name">{filename}</span>
        <span className="download-status">{statusText(item)}</span>
      </button>
      <div className="download-actions">
        {item.state === 'progressing' && (
          <IconButton
            label={`Pause ${filename}`}
            icon={Pause}
            tabIndex={tabIndex}
            onClick={() => send({ type: 'download.pause', id })}
          />
        )}
        {(item.state === 'paused' || isStalled(item)) && (
          <IconButton
            label={`Resume ${filename}`}
            icon={Play}
            tabIndex={tabIndex}
            onClick={() => send({ type: 'download.resume', id })}
          />
        )}
        {isRunning(item) && (
          <IconButton
            label={`Cancel ${filename}`}
            icon={X}
            tabIndex={tabIndex}
            onClick={() => send({ type: 'download.cancel', id })}
          />
        )}
        {done && (
          <IconButton
            label={`Show ${filename} in its folder`}
            icon={FolderOpen}
            tabIndex={tabIndex}
            onClick={() => send({ type: 'download.showInFolder', id })}
          />
        )}
      </div>
      {isRunning(item) && <Progress item={item} />}
    </li>
  )
}

function Progress({ item }: { item: DownloadItem }) {
  const fraction = item.total > 0 ? Math.min(1, item.received / item.total) : null
  return (
    <div
      className="download-progress"
      role="progressbar"
      aria-label={item.filename}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={fraction === null ? undefined : Math.round(fraction * 100)}
      data-unknown={fraction === null}
    >
      <div style={{ transform: fraction === null ? undefined : `scaleX(${fraction})` }} />
    </div>
  )
}

function statusText(item: DownloadItem): string {
  const from = siteName(item.url)
  const parts: string[] = []
  if (isRunning(item)) {
    parts.push(
      item.total > 0 ? `${formatBytes(item.received)} of ${formatBytes(item.total)}` : formatBytes(item.received)
    )
  }
  switch (item.state) {
    case 'progressing':
      break
    case 'paused':
      parts.push('Paused')
      break
    case 'completed':
      parts.push(formatBytes(item.total || item.received))
      break
    case 'cancelled':
      parts.push('Cancelled')
      break
    case 'interrupted':
      parts.push(item.canResume ? 'Connection lost' : 'Did not finish. Download it again from the page.')
      break
  }
  if (from && (item.state !== 'interrupted' || item.canResume)) parts.push(from)
  if (item.state === 'completed') parts.push(formatWhen(item.startedAt))
  return parts.join(' · ')
}
