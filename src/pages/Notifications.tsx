import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Bell, CalendarRange, CalendarX, CheckCheck, Megaphone, PartyPopper, Repeat } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api/endpoints'
import type { Notice } from '../api/types'
import { Button, Empty, ErrorNote, PageHead } from '../components/ui'
import { useFmt, useT } from '../lib/i18n'
import { describeNotice } from '../lib/notices'
import { keys, useNotices } from '../lib/queries'

const ICONS: Record<Notice['type'], LucideIcon> = {
  ASSIGNED: CalendarRange,
  SHIFT_CHANGED: Repeat,
  SHIFT_CANCELLED: CalendarX,
  EVENT_CHANGED: Repeat,
  EVENT_UNASSIGNED: PartyPopper,
  EVENT_ANNOUNCED: Megaphone,
}

/** The worker's notices: newest first, unread ones marked. Tapping one marks it read and opens the schedule. */
export default function Notifications() {
  const t = useT()
  const fmt = useFmt()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const notices = useNotices()

  const refresh = () => queryClient.invalidateQueries({ queryKey: keys.notifications() })
  const markRead = useMutation({ mutationFn: (id: number) => api.notifications.markRead(id), onSettled: refresh })
  const markAll = useMutation({ mutationFn: () => api.notifications.markAllRead(), onSettled: refresh })

  const items = notices.data?.pages.flatMap((page) => page.items) ?? []
  const unread = notices.data?.pages[0]?.unreadCount ?? 0
  const when = new Intl.DateTimeFormat(fmt.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

  const open = (notice: Notice) => {
    if (!notice.readAt) markRead.mutate(notice.id)
    navigate('/')
  }

  return (
    <div className="page" style={{ maxWidth: 720 }}>
      <PageHead title={t.inbox.title} sub={t.inbox.sub}>
        {unread > 0 && (
          <Button icon={CheckCheck} onClick={() => markAll.mutate()} loading={markAll.isPending}>
            {t.inbox.markAll}
          </Button>
        )}
      </PageHead>

      <ErrorNote error={notices.error ?? markAll.error} />

      {notices.isSuccess && items.length === 0 ? (
        <div className="card">
          <Empty icon={Bell} title={t.inbox.emptyTitle}>
            {t.inbox.emptyBody}
          </Empty>
        </div>
      ) : (
        items.length > 0 && (
          <div className="card">
            <ul className="alert-list notice-list">
              {items.map((notice) => {
                const text = describeNotice(notice, t, fmt)
                const Icon = ICONS[notice.type]
                return (
                  <li key={notice.id}>
                    <button className={notice.readAt ? 'alert-item notice' : 'alert-item notice unread'} onClick={() => open(notice)}>
                      <Icon size={16} strokeWidth={1.5} className="alert-icon" aria-hidden />
                      <span className="grow">
                        <span className="alert-title">{text.title}</span>
                        {text.lines.map((line, i) => (
                          <span key={i} className="secondary">
                            {line}
                          </span>
                        ))}
                      </span>
                      <span className="notice-meta">
                        <time dateTime={notice.createdAt}>{when.format(new Date(notice.createdAt))}</time>
                        {!notice.readAt && <span className="notice-dot" aria-label={t.inbox.unread} />}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        )
      )}

      {notices.hasNextPage && (
        <div style={{ marginTop: 12 }}>
          <Button variant="ghost" onClick={() => notices.fetchNextPage()} loading={notices.isFetchingNextPage}>
            {t.inbox.older}
          </Button>
        </div>
      )}
    </div>
  )
}
