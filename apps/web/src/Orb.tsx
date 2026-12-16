import { useEffect, useRef, type RefObject } from 'react'
import { advance, startMotion } from './orb-motion'
import { paintOrb } from './orb-paint'
import type { VoiceLevels } from './voice/session'

interface OrbProps {
  active: boolean
  levels?: RefObject<VoiceLevels>
}

export function Orb({ active, levels }: OrbProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const signal = useRef({ active, levels })
  signal.current = { active, levels }

  useEffect(() => {
    const element = canvas.current!
    const ctx = element.getContext('2d')
    if (!ctx) return
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const motion = startMotion()
    let frame = 0
    let previous: number | undefined
    let visible = true
    function draw(time: number) {
      const elapsed = previous === undefined ? 0 : (time - previous) / 1000
      previous = time
      const { levels, active } = signal.current
      advance(motion, elapsed, levels?.current, active)
      paintOrb(ctx!, motion)
      frame = requestAnimationFrame(draw)
    }
    function resume() {
      cancelAnimationFrame(frame)
      previous = undefined
      if (document.hidden || !visible) return
      if (reduced.matches) paintOrb(ctx!, startMotion())
      else frame = requestAnimationFrame(draw)
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (visible === entry.isIntersecting) return
      visible = entry.isIntersecting
      resume()
    })
    observer.observe(element)
    reduced.addEventListener('change', resume)
    document.addEventListener('visibilitychange', resume)
    resume()
    return () => {
      observer.disconnect()
      reduced.removeEventListener('change', resume)
      document.removeEventListener('visibilitychange', resume)
      cancelAnimationFrame(frame)
    }
  }, [])

  return (
    <div className="orb" aria-hidden="true">
      <canvas width="480" height="480" ref={canvas} />
    </div>
  )
}
