import { useState } from 'react'
import { Award, ChevronDown, Feather, Leaf, MoonStar, Star, Sun } from 'lucide-react'
import { updateMilestones, type GuestLibrary } from './catalog'
import { emblems, lifetimeWorks, type Threshold } from './milestones'
import './milestones.css'

const motifs = { 3: Leaf, 5: Feather, 10: MoonStar, 25: Star, 100: Sun }

export function BookEmblem({ emblem }: { emblem?: Threshold }) {
  if (!emblem) return null
  const Motif = motifs[emblem]
  return <span className="book-emblem" role="img" aria-label={emblems.find(tier => tier.works === emblem)!.name}>
    <Motif size={20} aria-hidden />
  </span>
}

export function MilestonePanel({ library, onSaved }: {
  library: GuestLibrary
  onSaved: (library: GuestLibrary) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
  const { milestones } = library
  const count = lifetimeWorks(library.books)
  const earned = milestones?.earnedThrough ?? 0
  const pending = emblems.filter(tier => tier.works > (milestones?.seenThrough ?? 0) && tier.works <= earned)

  async function save(action: Parameters<typeof updateMilestones>[0]) {
    setSaving(true)
    setError(false)
    try {
      onSaved(await updateMilestones(action))
    } catch {
      setError(true)
    } finally {
      setSaving(false)
    }
  }

  return <div className="milestones">
    <button className="milestone-toggle" aria-expanded={expanded} onClick={() => {
      if (!expanded && pending.length && milestones && !saving) void save({ seenThrough: milestones.earnedThrough })
      setExpanded(!expanded)
    }}>
      <Award size={20} aria-hidden />Milestones
      <span>{count} unique {count === 1 ? 'work' : 'works'}</span>
      <ChevronDown size={18} aria-hidden />
    </button>
    <div aria-live="polite">
      {pending.length > 0 && <div className="milestone-welcome">
        <strong>{milestones?.seenThrough ? 'New milestones' : 'Welcome to your milestones'}</strong>
        <p>You earned {new Intl.ListFormat('en').format(pending.map(tier => tier.name + ' (' + tier.works + ' works)'))}.
          Open Milestones to choose an emblem.</p>
      </div>}
    </div>
    {error && <p role="alert">Couldn’t save your milestone changes. Try again or reload your library.</p>}
    {expanded && <div className="emblems">
      <p>Choose an emblem for Completed books. Each work counts once, even in the archive.
        Earned emblems stay yours if your total changes.</p>
      {emblems.map(({ works, name }) => {
        const available = works <= earned
        const chosen = milestones?.emblem === works
        return <div className="emblem-row" key={works}>
          <BookEmblem emblem={works} />
          <div><strong>{name}</strong>
            <p>{works} works · {count >= works ? 'Eligible' : available ? 'Below threshold · Kept' : 'Not yet earned'}</p>
          </div>
          {available && <button aria-label={(chosen ? 'Hide ' : 'Display ') + name} className={chosen ? 'secondary selected' : 'secondary'}
            disabled={saving} onClick={() => void save({ emblem: chosen ? undefined : works })}>
            {chosen ? 'Hide' : 'Display'}
          </button>}
        </div>
      })}
    </div>}
  </div>
}
