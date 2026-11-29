import { useState } from 'react'
import { Presentation } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { Submission } from '../lib/types'
import { isOwner } from '../lib/roles'

/** Super admin only: downloads all results as an editable PowerPoint deck. */
export default function ExportPptButton({ className = 'secondary' }: { className?: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function run() {
    setBusy(true)
    setError(null)
    try {
      const [subs, people] = await Promise.all([
        supabase.from('submissions').select('*').eq('status', 'submitted'),
        supabase.from('profiles').select('id, email', { count: 'exact' }).eq('active', true),
      ])
      if (subs.error) throw new Error(subs.error.message)
      const members = ((people.data ?? []) as { email: string }[]).filter((p) => !isOwner(p.email)).length
      const { exportResultsPpt } = await import('../lib/exportPpt')
      await exportResultsPpt((subs.data ?? []) as Submission[], members)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button type="button" className={className} disabled={busy} onClick={() => void run()}><Presentation size={15} /> {busy ? 'Building the slides…' : 'Export to PowerPoint'}</button>
      {error && <span className="error small">{error}</span>}
    </>
  )
}
