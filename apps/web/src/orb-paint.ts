import type { Motion } from './orb-motion'

type Brush = CanvasRenderingContext2D

// Keep a single, stationary dither layer for all frames and call states.
let grain: HTMLCanvasElement | undefined
function texture() {
  if (grain) return grain
  grain = document.createElement('canvas')
  grain.width = grain.height = 480
  const ctx = grain.getContext('2d')!
  const image = ctx.createImageData(480, 480)
  let seed = 7321
  for (let i = 0; i < image.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const shade = seed & 0x80000000 ? 255 : 18
    image.data[i] = image.data[i + 1] = image.data[i + 2] = shade
    image.data[i + 3] = (seed >>> 24) * 0.105
  }
  ctx.putImageData(image, 0, 0)
  return grain
}

const colors = [
  ['#ffbd36', '#ff7730'],
  ['#ff6826', '#ff3752'],
  ['#bb2356', '#f14624'],
  ['#da3050', '#ff8851'],
]

// Draw the same flowing surface at a sequence of depths. The folds appear
// where the tangent reverses and the strands converge into a bright edge.
function ribbon(ctx: Brush, layer: number, m: Motion) {
  const t = m.phase
  const phase = layer * 1.85 + t * (layer % 2 ? -0.86 : 1)
  const y = -53 + layer * 26 + 11 * Math.cos(phase) - 8 * m.pulse
  const height = 34 + 26 * m.pulse + 18 * m.brightness
  const tilt = 28 * Math.cos(0.73 * t + layer)
  const band = ctx.createLinearGradient(-82, y - 24, 82, y + 56)
  band.addColorStop(0, colors[layer][0])
  band.addColorStop(1, colors[layer][1])
  ctx.fillStyle = band
  ctx.strokeStyle = '#fff4cb'
  ctx.lineWidth = 0.56
  for (let i = 0; i < 27; i++) {
    const depth = i / 26
    const a = phase + depth * 2.4
    const center = y + depth * 44 + height * 0.48 * Math.sin(a + 2.7)
    const x = 20 * Math.sin(a + 1.6) + 10 * m.output
    const slope = height * 0.65 * Math.cos(a - 0.3)
    ctx.beginPath()
    ctx.moveTo(-120, y + depth * 50 - tilt)
    ctx.bezierCurveTo(
      -67,
      y + height * 1.72 * Math.cos(a),
      x - 49,
      center + slope,
      x,
      center,
    )
    ctx.bezierCurveTo(
      x + 49,
      center - slope,
      65,
      y + height * 1.53 * Math.sin(a),
      120,
      y + depth * 36 + tilt,
    )
    ctx.globalAlpha = 0.48 - 0.3 * depth + 0.09 * m.brightness
    ctx.stroke()
    ctx.lineTo(120, 120)
    ctx.lineTo(-120, 120)
    ctx.globalAlpha = 0.084
    ctx.fill()
  }
  ctx.globalAlpha = 1
}

export function paintOrb(ctx: Brush, motion: Motion) {
  const { phase, lift, input, output, pulse } = motion
  const sway = Math.sin(phase * 1.78)
  const radius = 0.966 + 0.014 * sway + 0.063 * pulse
  ctx.setTransform(2, 0, 0, 2, 240, 240)
  ctx.clearRect(-120, -120, 240, 240)
  ctx.save()
  ctx.translate(1.9 * Math.cos(phase), -3.1 * sway - 5 * lift)
  ctx.scale(radius, radius)
  ctx.rotate(-0.27 + 0.17 * Math.sin(phase * 0.85) + 0.17 * (input - output))
  ctx.beginPath()
  ctx.arc(0, 0, 102, 0, Math.PI * 2)
  ctx.clip()

  const sky = ctx.createLinearGradient(-21, -102, 18, 102)
  sky.addColorStop(0, '#fffbe6')
  sky.addColorStop(0.26 + input * 0.12, '#ffda86')
  sky.addColorStop(0.62, '#ff7251')
  sky.addColorStop(1, '#ff9b5f')
  ctx.fillStyle = sky
  ctx.fillRect(-103, -103, 206, 206)
  for (let layer = 0; layer < colors.length; layer++) ribbon(ctx, layer, motion)

  const light = ctx.createRadialGradient(-34, -58, 0, -32, -64, 100)
  light.addColorStop(0, '#fffbd7a8')
  light.addColorStop(1, '#ffdd8600')
  ctx.fillStyle = light
  ctx.fillRect(-103, -103, 206, 206)
  const rim = ctx.createRadialGradient(0, -7, 43, 0, 0, 102)
  rim.addColorStop(0, '#fff3c000')
  rim.addColorStop(0.67, '#ffbfa512')
  rim.addColorStop(0.93, '#ffdab977')
  rim.addColorStop(1, '#fff4dfec')
  ctx.fillStyle = rim
  ctx.fillRect(-103, -103, 206, 206)
  ctx.drawImage(texture(), -120, -120, 240, 240)
  ctx.restore()
}
