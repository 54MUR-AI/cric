import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import db, { type MeetingMinutes } from '../lib/db'
import { offlineInsert, offlineUpdate, offlineDelete } from '../lib/offlineWrite'
import { useToast } from '../components/ui/Toast'

interface ProfileRef {
  display_name: string
}

interface Meeting {
  id: string
  date: string
  title?: string
  created_by?: string
  notes?: string
  created_at?: string
  profiles?: ProfileRef
}

interface AgendaItem {
  id: string
  meeting_id: string
  title: string
  sort_order: number
  description?: string
  proposer?: string
  seconder?: string
  vote_yes?: number
  vote_no?: number
  vote_abstain?: number
  outcome?: 'passed' | 'failed' | 'tabled' | null
  vote_notes?: string | null
  notes?: string
  completed?: boolean
  created_at?: string
}

interface MeetingDetail extends Meeting {
  agenda_items: AgendaItem[]
  minutes: MeetingMinutes[]
}

function sortMinutes(rows: MeetingMinutes[]): MeetingMinutes[] {
  return [...rows].sort((a, b) => {
    const aKey = a.received_at || a.created_at || ''
    const bKey = b.received_at || b.created_at || ''
    return bKey.localeCompare(aKey)
  })
}

async function readCachedMeetingDetail(id: string): Promise<MeetingDetail | null> {
  const meeting = await db.meetings.get(id)
  if (!meeting) return null
  const agendaItems = await db.meeting_agenda_items.where('meeting_id').equals(id).sortBy('sort_order')
  const minutes = sortMinutes(await db.meeting_minutes.where('meeting_id').equals(id).toArray())
  return { ...meeting, agenda_items: agendaItems, minutes }
}

export function useMeetings() {
  const [meetings, setMeetings] = useState<Meeting[]>([])
  const [loading, setLoading] = useState(true)
  const toast = useToast()

  async function fetchMeetings() {
    const cached = await db.meetings.orderBy('date').reverse().toArray()
    if (cached.length) setMeetings(cached)
    const { data } = await supabase.from('meetings').select('*').order('date', { ascending: false })
    if (data) { setMeetings(data); db.meetings.bulkPut(data) }
    setLoading(false)
  }

  useEffect(() => { fetchMeetings() }, [])

  async function createMeeting(meeting: Partial<Meeting>) {
    const { data, queued } = await offlineInsert('meetings', meeting)
    if (data) {
      setMeetings((prev) => {
        if (prev.some(m => m.id === data.id)) return prev
        return [data, ...prev]
      })
      db.meetings.put(data)
      toast.info(queued ? 'Meeting queued — will sync when online' : 'Meeting created')
    }
    return data
  }

  async function updateMeeting(id: string, updates: Partial<Meeting>) {
    setMeetings((prev) => prev.map((m) => (m.id === id ? { ...m, ...updates } : m)))
    const { data, queued } = await offlineUpdate('meetings', id, updates)
    if (queued) {
      db.meetings.put({ ...meetings.find(m => m.id === id), ...updates })
      toast.info('Meeting update queued — will sync when online')
    } else if (data) {
      setMeetings((prev) => prev.map((m) => (m.id === id ? { ...m, ...data } : m))); db.meetings.put({ ...meetings.find(m => m.id === id), ...data }); toast.success('Meeting updated')
    } else { fetchMeetings(); throw new Error('Update failed') }
    return data
  }

  async function deleteMeeting(id: string) {
    const current = meetings
    setMeetings((prev) => prev.filter((m) => m.id !== id))
    try {
      const { queued } = await offlineDelete('meetings', id)
      await db.meetings.delete(id)
      await db.meeting_agenda_items.where('meeting_id').equals(id).delete()
      await db.meeting_minutes.where('meeting_id').equals(id).delete()
      toast.info(queued ? 'Meeting deletion queued — will sync when online' : 'Meeting deleted')
    } catch { setMeetings(current); toast.error('Failed to delete meeting') }
  }

  async function getMeetingWithItems(id: string): Promise<MeetingDetail | null> {
    const cached = await readCachedMeetingDetail(id)

    const { data: meeting, error: meetingError } = await supabase
      .from('meetings')
      .select('*')
      .eq('id', id)
      .maybeSingle()

    if (meetingError || !meeting) return cached

    await db.meetings.put(meeting)

    let agendaItems = cached?.agenda_items ?? []
    const { data: items, error: itemsError } = await supabase
      .from('meeting_agenda_items')
      .select('*')
      .eq('meeting_id', id)
      .order('sort_order')
    if (!itemsError && items) {
      agendaItems = items
      await db.meeting_agenda_items.where('meeting_id').equals(id).delete()
      if (items.length) await db.meeting_agenda_items.bulkPut(items)
    }

    let minutes = cached?.minutes ?? []
    const { data: minuteRows, error: minutesError } = await supabase
      .from('meeting_minutes')
      .select('*')
      .eq('meeting_id', id)
    if (!minutesError && minuteRows) {
      minutes = sortMinutes(minuteRows)
      await db.meeting_minutes.where('meeting_id').equals(id).delete()
      if (minuteRows.length) await db.meeting_minutes.bulkPut(minuteRows)
    }

    return { ...meeting, agenda_items: agendaItems, minutes }
  }

  return { meetings, loading, createMeeting, updateMeeting, deleteMeeting, getMeetingWithItems, refetch: fetchMeetings }
}
