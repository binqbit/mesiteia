import { useEffect, useRef } from 'react'

// Layer translucent ribbons over a grain field. Animate only their phase,
// leaving the soft edge and grain stationary so the light reads as one form.
export function Orb({ active }: { active: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context) return
    const ctx = context
    ctx.setTransform(2, 0, 0, 2, 240, 240)

    const grain = document.createElement('canvas')
    grain.width = grain.height = 480
    const gc = grain.getContext('2d')!
    const pixels = gc.createImageData(480, 480)
    for (let i = 0; i < pixels.data.length; i += 4) {
      const shade = Math.random() < 0.5 ? 255 : 15
      pixels.data.set([shade, shade, shade, Math.random() * 31], i)
    }
    gc.putImageData(pixels, 0, 0)
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    let previous = -1000
    function draw(time: number) {
      if (!reduced.matches) frame = requestAnimationFrame(draw)
      if (time - previous < (active ? 32 : 60)) return
      previous = time
      const t = time * (active ? 0.0018 : 0.00048)
      ctx.clearRect(-120, -120, 240, 240)
      ctx.save()
      ctx.rotate(-0.21 + 0.09 * Math.cos(t))
      ctx.beginPath()
      ctx.arc(0, 0, 103, 0, Math.PI * 2)
      ctx.clip()

      const wash = ctx.createLinearGradient(0, -100, 22, 100)
      wash.addColorStop(0, '#fff9e7')
      wash.addColorStop(0.25, '#ffd78d')
      wash.addColorStop(0.55, '#ff8454')
      wash.addColorStop(0.87, '#ee574b')
      wash.addColorStop(1, '#ffbc87')
      ctx.fillStyle = wash
      ctx.fillRect(-110, -110, 220, 220)

      const colors = ['#ffad37', '#fc5a22', '#b13669', '#ff6545']
      colors.forEach((color, j) => {
        const phase = j * 2.2 + Math.sin(t + j)
        for (let i = 0; i < 30; i++) {
          const f = i / 29
          ctx.beginPath()
          for (let x = -110; x <= 110; x += 2) {
            const y =
              -37 +
              j * 20 +
              f * 48 +
              (23 + 13 * f) * Math.sin(x / 48 + phase + f * 2.8) +
              11 * Math.sin(x / 28 - t + j)
            ctx.lineTo(x, y)
          }
          ctx.strokeStyle = 'rgba(255,249,226,' + (0.4 - 0.23 * f) + ')'
          ctx.lineWidth = 0.69
          ctx.stroke()
          ctx.lineTo(110, 110)
          ctx.lineTo(-110, 110)
          ctx.fillStyle = color + '0f'
          ctx.fill()
        }
      })
      const sheen = ctx.createRadialGradient(0, 0, 50, 0, 0, 104)
      sheen.addColorStop(0, '#fffad800')
      sheen.addColorStop(0.64, '#fff1cf18')
      sheen.addColorStop(0.94, '#ffe2b59f')
      sheen.addColorStop(1, '#fff4e4f8')
      ctx.fillStyle = sheen
      ctx.fillRect(-110, -110, 220, 220)
      ctx.drawImage(grain, -120, -120, 240, 240)
      ctx.restore()
    }
    draw(0)
    return () => cancelAnimationFrame(frame)
  }, [active])
  return (
    <div className={'orb' + (active ? ' talking' : '')} aria-hidden="true">
      <canvas width="480" height="480" ref={canvas} />
    </div>
  )
}
