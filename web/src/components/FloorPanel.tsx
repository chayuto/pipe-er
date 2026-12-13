import { HospitalFloor, type ActionPulse } from './HospitalFloor'
import type { FloorEventKind, FloorEventView, TickSnapshot } from '../engine/types'

const META: Record<FloorEventKind, { g: string; tone: 'good' | 'bad' | 'warn' }> = {
  PatientAdmitted: { g: '✔', tone: 'good' },
  ResultFiled: { g: '✔', tone: 'good' },
  PhantomPatient: { g: '✖', tone: 'bad' },
  WrongChart: { g: '✖', tone: 'bad' },
  LabBatchDropped: { g: '✖', tone: 'bad' },
  BedsLocked: { g: '✖', tone: 'bad' },
  CmoStress: { g: '▲', tone: 'warn' },
  RetryStorm: { g: '▲', tone: 'warn' },
  WaveCleared: { g: '★', tone: 'good' },
}

interface Props {
  events: FloorEventView[]
  snap: TickSnapshot | null
  actionPulse?: ActionPulse | null
}

/** Text feed + live pixel monitor of what the hospital is experiencing. */
export function FloorPanel({ events, snap, actionPulse }: Props) {
  return (
    <>
      <div style={{ marginBottom: 10 }}>
        <HospitalFloor
          events={events}
          load={snap ? snap.queue.length / Math.max(1, snap.buffer_cap) : 0}
          running={snap?.status === 'Running'}
          actionPulse={actionPulse}
        />
      </div>
      {snap && (
        <section className="panel" data-testid="shift-stats" style={{ marginBottom: 10 }}>
          <h2>Shift stats</h2>
          <div className="stats">
            <span>Delivered</span><span>{snap.delivered}</span>
            <span>Caught</span><span>{snap.caught}</span>
            <span>Bounced</span><span>{snap.bounced}</span>
            <span>False rejects</span><span>{snap.false_rejects}</span>
            {snap.dead_lettered > 0 && <><span>Dead-lettered (AR)</span><span data-testid="stat-dlq">{snap.dead_lettered}</span></>}
            <span>Progress</span><span>{snap.resolved}/{snap.total}</span>
          </div>
        </section>
      )}
      <section className="panel" aria-label="Hospital floor" data-testid="floor-panel">
        <h2>Hospital floor</h2>
        <div aria-live="polite" aria-relevant="additions" data-testid="floor-live">
          {events.length === 0 && <div className="empty">All quiet.</div>}
          {events.slice(0, 14).map((e) => {
            const m = META[e.kind]
            return (
              <div key={e.seq} className={`floor-event ${m.tone}`}>
                <span className="g">{m.g}</span>
                <span>{e.text}</span>
              </div>
            )
          })}
        </div>
      </section>
    </>
  )
}
